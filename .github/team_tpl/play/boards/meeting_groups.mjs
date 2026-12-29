// Groups of a meeting on the page: the panel of whoever leads, the frame of whoever takes part, the way back to all together.
import { boundsOf } from "./shared/geometry.mjs";
import { framesInOrder } from "./shared/objects.mjs";
import { MOST_GROUPS } from "./shared/meeting_words.mjs";
import { element, iconButton, openMenu, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";

const AROUND = 60;
const FARTHEST = 0.9;

export class Groups {
  constructor(meeting) {
    this.meeting = meeting;
    this.places = new Map();   // what the leader has chosen for a person before the start: person -> frame
    this.count = 3;
    this.minutes = 10;
    this.isLocked = false;
    meeting.screen.groups = this;
  }

  get state() {
    return this.meeting.state.groups || null;
  }

  get frames() {
    return framesInOrder([...this.meeting.screen.store.objects.values()]).filter(frame => frame.isGroup);
  }

  get mine() {
    return this.state?.people?.[this.meeting.me.id] || null;
  }

  get isLeader() {
    return !!this.state && this.state.byId === this.meeting.me.id;
  }

  entries() {
    return this.meeting.may("groups") && this.meeting.screen.store.canEdit ? [["Вести", [{ name: "groups", sign: "rooms", label: "Группы",
      isOn: !!this.state, run: () => this.meeting.screen.side.open("groups") }]]] : [];
  }

  // Everybody in the room except me: the leader walks between the groups.
  people() {
    const all = new Map([...this.meeting.screen.live.others.values()].map(({ id, name }) => [id, name]));
    all.delete(this.meeting.me.id);
    return [...all].map(([person, name]) => ({ person, name }));
  }

  // ---------------------------------------------------------------- my own frame

  changed() {
    const { screen } = this.meeting;
    const { view } = screen;
    const { mine, state } = this;
    const key = mine ? `${state.id} ${mine.frame}` : "";
    const wasIn = this.key;
    this.key = key;
    view.holdCamera = mine && state.isLocked && !this.isLeader ? camera => this.held(camera) : null;
    if (key && key !== wasIn) {
      screen.live.follow("");
      this.goHome();
      const frame = screen.store.objects.get(mine.frame);
      toast(`Ваша группа: ${frame?.text || "без названия"}`);
    } else if (wasIn && !state) {
      toast("Группы закончились, все снова вместе");
    }
    screen.side?.kind === "groups" && screen.side.boardChanged();
  }

  goHome(id = this.mine?.frame) {
    const { view, store } = this.meeting.screen;
    const frame = store.objects.get(id);
    frame && view.flyTo(view.cameraFor(boundsOf(frame), { margin: 24, largest: 1.5 }));
  }

  // The screen never shows more than the own frame with a little room around it; inside of it everybody moves freely.
  held(camera) {
    const { view, store } = this.meeting.screen;
    const frame = store.objects.get(this.mine?.frame);
    if (!frame) {
      return camera;
    }
    const box = boundsOf(frame);
    const usual = view.cameraFor(box, { margin: 24, largest: 1.5 });
    const zoom = Math.max(camera.zoom, usual.zoom * FARTHEST);
    const isFarther = zoom !== camera.zoom;
    const clamp = (start, size, from, length) => {
      const [least, most] = [from - AROUND / zoom, from + length + AROUND / zoom - size];
      return least > most ? (least + most) / 2 : Math.max(least, Math.min(most, start));
    };
    // The bars lie over the edge of the canvas, so there may be so much more of the board under them.
    const bar = 70 / zoom;
    const from = isFarther ? usual : camera;
    return { zoom, x: clamp(from.x, view.width / zoom, box.x - bar, box.width + bar * 2),
      y: clamp(from.y, view.height / zoom, box.y - bar, box.height + bar * 2) };
  }

  pills() {
    const { state, mine, meeting } = this;
    if (!state) {
      return [];
    }
    const { store, side } = meeting.screen;
    const button = (name, label, run) => element("button", { type: "button", class: "ghost small", "data-action": name,
      onclick: run }, label);
    if (mine && !this.isLeader) {
      const frame = store.objects.get(mine.frame);
      return [element("div", { class: "pill groups" }, icon(state.isLocked ? "lock" : "rooms", 18),
        element("span", { class: "words" }, `Группа: ${frame?.text || "без названия"}`),
          button("group-home", "К рамке", () => this.goHome()),
        state.isLocked ? null : button("group-choose", "Другая", event => this.choose(event.currentTarget)))];
    }
    const mayEnd = meeting.may("groups") && store.canEdit;
    return [element("div", { class: "pill groups" }, icon("rooms", 18), element("span", { class: "words" },
      `Группы: ${Object.keys(state.people || {}).length} чел.`),
    this.isLeader ? null : button("group-choose", "Войти в группу", event => this.choose(event.currentTarget)),
    mayEnd ? button("groups-open", "Кто где", () => side.open("groups")) : null,
    mayEnd ? button("groups-end", "Вернуть всех", () => this.end()) : null)];
  }

  choose(anchor) {
    openMenu(anchor, this.frames.map(frame => ({ name: `group-${frame.id}`, icon: "rooms", label: frame.text || "Группа",
      run: () => this.meeting.ask("breakout_move", { frame: frame.id }) })));
  }

  async end() {
    if (await this.meeting.ask("breakout_end")) {
      this.meeting.isAlone || await this.meeting.ask("bring", { client: this.meeting.screen.live.room.me() });
    }
  }

  // ---------------------------------------------------------------- the panel of the leader

  async start() {
    const people = this.people().map(entry => ({ ...entry, ...(this.places.get(entry.person)
      ? { frame: this.places.get(entry.person) } : {}) }));
    if (!people.length) {
      toast("Раздавать некого: на доске сейчас только вы");
      return;
    }
    if (await this.meeting.ask("breakout_start", { people, lock: this.isLocked, ...(this.minutes > 0 ? { minutes: this.minutes } : {}) })) {
      this.places.clear();
    }
  }

  async make(frame = "") {
    const answer = await this.meeting.ask("breakout_make", { count: this.count, ...(frame ? { frame } : {}) });
    if (answer) {
      toast(`Групп добавлено: ${answer.frames.length}`, { action: "Показать", onAction: () => this.goHome(answer.frames[0].id) });
    }
  }

  build(side) {
    const { screen } = this.meeting;
    const { store, tools } = screen;
    const { frames, state } = this;
    const people = this.people();
    const placeOf = person => state?.people?.[person]?.frame || this.places.get(person) || "";
    const known = new Map([...Object.entries(state?.people || {}).map(([person, { name }]) => [person, name]),
      ...people.map(({ person, name }) => [person, name])]);
    known.delete(this.meeting.me.id);
    const number = (name, label, value, least, most, run) => element("label", { class: "field" }, element("span", {}, label),
      element("input", { type: "number", min: least, max: most, value: String(value), "data-group": name, inputmode: "numeric",
        onchange: event => run(Math.max(least, Math.min(most, Math.round(Number(event.target.value) || 0)))) }));
    const chosen = [...tools.selection].map(id => store.objects.get(id)).filter(object => object?.type === "frame" && !object.isStub);
    const add = element("section", { class: "stack" },
      number("count", "Сколько групп добавить", this.count, 1, MOST_GROUPS, value => {
        this.count = value;
      }),
      element("div", { class: "actions" },
        element("button", { type: "button", class: frames.length ? "ghost" : "primary", "data-action": "groups-add",
          onclick: () => this.make() },
          "Пустые рамки"),
        chosen.length === 1 ? element("button", { type: "button", class: "ghost", "data-action": "groups-clone",
          onclick: () => this.make(chosen[0].id) }, `Копии «${(chosen[0].text || "рамки").slice(0, 20)}»`) : null,
        chosen.length && chosen.some(frame => !frame.isGroup) ? element("button",
          { type: "button", class: "ghost", "data-action": "groups-mark",
          onclick: () => this.meeting.ask("breakout_make", { frames: chosen.map(frame => frame.id) }) }, "Выбранные рамки") : null),
      element("p", { class: "muted" }, chosen.length ? "Копия рамки уносит всё, что на ней лежит."
        : "Выберите рамку с заданием, и её можно будет повторить для каждой группы."));
    const listed = frames.map(frame => {
      const inside = [...known].filter(([person]) => placeOf(person) === frame.id);
      const name = element("input", { value: frame.text || "", maxlength: 80, "aria-label": "Название группы", "data-group-name": frame.id,
        disabled: !store.canEdit, onchange: () => store.edit([{ id: frame.id, set: { text: name.value.trim() || "Группа" } }]) });
      return element("li", { "data-group-frame": frame.id }, element("div", { class: "grouphead" }, name,
        iconButton("fit", "Показать рамку", () => this.goHome(frame.id), { "data-action": "group-show" }),
        iconButton("close", "Больше не группа, рамка останется", () => this.meeting.ask("breakout_make", { frames: [frame.id], on: false }),
          { "data-action": "group-off" })),
      element("div", { class: "groupchips" }, inside.length ? inside.map(([person, title]) => this.chip(person, title, frame.id))
        : element("span", { class: "muted" }, state ? "никого" : "")));
    });
    const loose = [...known].filter(([person]) => !frames.some(frame => frame.id === placeOf(person)));
    const lock = element("input", { type: "checkbox", checked: this.isLocked, "data-action": "groups-lock", onchange: () => {
      this.isLocked = lock.checked;
    } });
    return [
      element("p", { class: "muted" }, "Каждая группа работает в своей рамке. Рамки групп остаются с доской и с её шаблоном."),
      frames.length ? element("ol", { class: "grouplist" }, listed) : null,
      loose.length && frames.length ? element("div", { class: "stack" },
        element("h3", {}, state ? "Без группы" : "Разойдутся поровну сами"),
        element("div", { class: "groupchips" }, loose.map(([person, title]) => this.chip(person, title, "")))) : null,
      frames.length && !state ? element("section", { class: "stack" }, number("minutes", "Таймер, минут. 0 = без него", this.minutes, 0,
        600, value => {
        this.minutes = value;
      }), element("label", { class: "check" }, lock, element("span", {}, "Из своей рамки не уйти")),
      element("button", { type: "button", class: "primary", "data-action": "groups-start", onclick: () => this.start() },
        `Развести по группам: ${people.length} чел.`)) : null,
      state ? element("button", { type: "button", class: "primary", "data-action": "groups-return", onclick: () => this.end() },
        "Вернуть всех")
        : element("details", { open: !frames.length }, element("summary", {}, "Добавить группы"), add)].filter(Boolean);
  }

  // A press on a person offers the other groups.
  chip(person, name, frame) {
    const chip = element("button", { type: "button", class: "ghost small groupchip", "data-person": person, onclick: () => openMenu(chip,
      [...this.frames.filter(other => other.id !== frame).map(other => ({ name: `to-${other.id}`, icon: "arrow_line",
        label: `В группу «${other.text || "Группа"}»`, run: () => this.put(person, name, other.id) })),
      frame && !this.state ? { name: "to-any", icon: "close", label: "Куда придётся",
        run: () => this.put(person, name, "") } : null]) }, name);
    return chip;
  }

  put(person, name, frame) {
    if (this.state) {
      this.meeting.ask("breakout_move", { person, name, frame });
    } else {
      frame ? this.places.set(person, frame) : this.places.delete(person);
      this.meeting.screen.side.boardChanged();
    }
  }
}
