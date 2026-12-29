// What a hand says over the board without leaving a trace: words at the cursor and the light of a pointer. Both go through the live room
// only; neither the base nor the history knows of them.
import { emojiOfWords, NAMELESS } from "./shared/meeting_words.mjs";
import { element } from "./dom.mjs";
import { pick, row, title } from "./look_menus.mjs";
import { icon } from "./icons.mjs";
import { personColor } from "./view.mjs";

const LONGEST = 120;
const SAY_MS = 90;
const QUIET_MS = 12000;
const NEUTRAL = "#868e96";

const isNameless = meeting => !!meeting.state.private?.isNameless;
export const colorOf = (meeting, name) => (isNameless(meeting) ? NEUTRAL : personColor(name));

// ---------------------------------------------------------------- words at the cursor

export class CursorWords {
  constructor(meeting) {
    this.meeting = meeting;
    this.bubbles = new Map();
    const { page, stop } = meeting.screen;
    this.layer = element("div", { class: "saylayer", "aria-live": "polite" });
    page.append(this.layer);
    page.addEventListener("pointermove", event => this.follow(event), { signal: stop.signal });
  }

  get isTouch() {
    return matchMedia("(max-width: 700px)").matches;
  }

  entries() {
    return this.meeting.me?.level === "view" ? [] : [["Сказать", [{ name: "say", sign: "sayhere", label: "Слова у курсора",
      run: () => this.open() }]]];
  }

  follow(event) {
    this.at = [event.clientX, event.clientY];
    this.box && this.placeBox();
  }

  placeBox() {
    if (this.isTouch || !this.at) {
      this.box.style.transform = "";
      return;
    }
    const { width, height } = this.box.getBoundingClientRect();
    const [x, y] = this.at;
    this.box.style.transform = `translate(${Math.round(Math.max(8, Math.min(innerWidth - width - 8, x + 16)))}px,`
      + ` ${Math.round(Math.max(8, Math.min(innerHeight - height - 8, y + 18)))}px)`;
  }

  open() {
    if (this.box) {
      this.input.focus();
      return;
    }
    const { screen } = this.meeting;
    const { store, view } = screen;
    // On a phone there is no cursor: the words stand in the middle of what is seen.
    store.cursor = this.isTouch || !store.cursor ? view.toWorld(view.left + view.width / 2, view.top + view.height / 2) : store.cursor;
    this.input = element("input", { maxlength: LONGEST, placeholder: "Все увидят сразу. Esc убирает", "aria-label": "Слова у курсора",
      autocomplete: "off", enterkeyhint: "send" });
    this.box = element("form", { class: `saybox${this.isTouch ? " is-low" : ""}`, "data-part": "say",
      style: `--person: ${colorOf(this.meeting, this.meeting.me.name)}`, onsubmit: event => {
        event.preventDefault();
        this.finish();
      } }, this.input, element("button", { type: "button", class: "tool", "aria-label": "Убрать", title: "Убрать (Esc)",
      onclick: () => this.close() }, icon("close", 18)));
    this.input.addEventListener("input", () => this.tell());
    this.input.addEventListener("keydown", event => {
      event.stopPropagation();
      if (event.key === "Escape") {
        this.close();
      }
    });
    screen.page.append(this.box);
    this.placeBox();
    this.input.focus({ preventScroll: true });
    this.tell();
  }

  tell() {
    clearTimeout(this.quiet);
    this.quiet = setTimeout(() => this.close(), QUIET_MS);
    this.later ||= setTimeout(() => {
      this.later = 0;
      this.box && this.meeting.send({ say: this.input.value.slice(0, LONGEST) });
    }, SAY_MS);
  }

  // Enter: the line is said, a greeting also flies up; the next one may follow at once.
  finish() {
    const text = this.input.value.trim();
    if (!text) {
      this.close();
      return;
    }
    this.meeting.send({ say: text, isWhole: true });
    const emoji = emojiOfWords(text);
    emoji && this.meeting.screen.live.react(emoji);
    this.input.value = "";
  }

  close() {
    clearTimeout(this.quiet);
    if (this.box) {
      this.meeting.send({ say: "" });
      this.box.remove();
      this.box = null;
      this.meeting.screen.canvas.focus({ preventScroll: true });
    }
  }

  // ---------------------------------------------------------------- the words of the others

  heard(message, person) {
    if (typeof message.say !== "string") {
      return;
    }
    const text = message.say.slice(0, LONGEST);
    const known = this.bubbles.get(person.connection);
    clearTimeout(known?.timer);
    // An empty line right after a whole one is only the field being cleared: the said words stay to be read.
    if (!text) {
      known && (known.timer = setTimeout(() => this.gone(person.connection), known.isWhole ? 4000 : 0));
      return;
    }
    const name = isNameless(this.meeting) ? NAMELESS : person.name;
    const node = known?.node || this.layer.appendChild(element("div", { class: "said", "data-said": person.connection }));
    node.style.setProperty("--person", colorOf(this.meeting, person.name));
    node.replaceChildren(element("small", {}, name), element("span", {}, text));
    this.bubbles.set(person.connection, { node, isWhole: !!message.isWhole,
      timer: setTimeout(() => this.gone(person.connection), QUIET_MS) });
    this.place();
  }

  gone(connection) {
    const known = this.bubbles.get(connection);
    clearTimeout(known?.timer);
    known?.node.remove();
    this.bubbles.delete(connection);
  }

  place() {
    const { view } = this.meeting.screen;
    this.bubbles.forEach(({ node }, connection) => {
      const cursor = view.cursors.get(connection);
      const [x, y] = Number.isFinite(cursor?.x) ? view.toScreen(cursor.x, cursor.y) : [view.left + view.width / 2, view.top + 120];
      // The arrow of the cursor carries the name already.
      node.querySelector("small").hidden = view.showsCursors && !view.hidesNames && Number.isFinite(cursor?.x);
      const { width, height } = node.getBoundingClientRect();
      node.style.transform = `translate(${Math.round(Math.max(8, Math.min(view.width - width - 8, x + 14)))}px,`
        + ` ${Math.round(Math.max(8, Math.min(view.height - height - 8, y + 34)))}px)`;
    });
  }
}

// ---------------------------------------------------------------- the pointer

const LASER = "boards.laser";
const LIFE_MS = { short: 1400, long: 4500 };
const LASER_SEND_MS = 55;
const MOST_POINTS = 400;
const COLORS = { red: ["Красная", "#ff2d2d"], green: ["Зелёная", "#12b76a"], blue: ["Синяя", "#2e90fa"], own: ["Цвет моего курсора", ""] };

const readLook = () => ({ color: "red", hasEdge: true, isLong: false, hasName: true, ...JSON.parse(localStorage.getItem(LASER) || "{}") });

export class Laser {
  constructor(meeting) {
    this.meeting = meeting;
    this.look = readLook();
    this.trails = new Map();
    this.outbox = [];
    meeting.screen.view.overlays.push(context => this.draw(context));
    meeting.screen.laser = this;
  }

  entries() {
    return this.meeting.me?.level === "view" ? [] : [["Сказать", [{ name: "laser", sign: "laser", label: "Указка",
      run: () => this.meeting.screen.tools.setTool("laser") }]]];
  }

  change(set) {
    this.look = { ...this.look, ...set };
    localStorage.setItem(LASER, JSON.stringify(this.look));
  }

  options(screen) {
    const turn = (name, label, sign) => pick(name, label, icon(sign), this.look[name], () => {
      this.change({ [name]: !this.look[name] });
      screen.showTool();
    });
    return [title("Указка"), row(Object.entries(COLORS).map(([color, [label, value]]) => pick(`laser_${color}`, label,
      element("span", { class: "laserdot",
        style: `background: ${value || personColor(this.meeting.me.name)}` }), this.look.color === color, () => {
        this.change({ color });
        screen.showTool();
      }))), row(turn("hasEdge", "Белая обводка", "marker"), turn("isLong", "Светит дольше", "clock"),
        turn("hasName", "Моё имя у следа", "people"))];
  }

  begin(start) {
    this.add("", [start.world], this.own());
    const move = ({ world }) => {
      this.add("", [world], this.own());
      this.outbox.push(world.map(Math.round));
      this.later ||= setTimeout(() => this.flush(), LASER_SEND_MS * Math.max(1, this.meeting.screen.live.others.size / 8));
    };
    return { move, finish: () => this.flush(), click: () => {
      this.outbox.push(start.world.map(Math.round));
      this.flush();
    }, cancel: () => {} };
  }

  own() {
    const { color, ...look } = this.look;
    return { ...look, color: COLORS[color][1] || personColor(this.meeting.me.name), name: this.meeting.me.name };
  }

  flush() {
    clearTimeout(this.later);
    this.later = 0;
    if (this.outbox.length) {
      const { hasEdge, isLong, hasName, color } = this.own();
      this.meeting.send({ laser: this.outbox.splice(0).slice(-MOST_POINTS), light: { hasEdge, isLong, hasName, color } });
    }
  }

  heard({ laser, light = {} }, person) {
    if (!Array.isArray(laser) || person.isGuest) {
      return;
    }
    const points = laser.slice(-MOST_POINTS).filter(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite));
    const color = /^#[0-9a-f]{6}$/i.test(light?.color) ? light.color : COLORS.red[1];
    const isHidden = isNameless(this.meeting);
    this.add(person.connection, points, { hasEdge: !!light?.hasEdge, isLong: !!light?.isLong, hasName: !!light?.hasName && !isHidden,
      color: isHidden ? NEUTRAL : color, name: person.name });
  }

  // A pause longer than the light lives begins a new line: two places are never joined by a stroke nobody has made.
  add(owner, points, look) {
    const now = performance.now();
    const known = this.trails.get(owner);
    const life = LIFE_MS[look.isLong ? "long" : "short"];
    const before = known && now - known.at < 260 ? known.points : (known?.points || []).concat(known ? [null] : []);
    // Points that came together were drawn one after another: they go out in that order too.
    const fresh = points.map(([x, y], index) => ({ x, y, until: now + life + index * 4 }));
    this.trails.set(owner, { look, at: now, points: [...before, ...fresh].slice(-MOST_POINTS) });
    this.meeting.screen.view.invalidate();
  }

  gone(connection) {
    this.trails.delete(connection);
  }

  draw(context) {
    const now = performance.now();
    const { view } = this.meeting.screen;
    for (const [owner, trail] of this.trails) {
      const life = LIFE_MS[trail.look.isLong ? "long" : "short"];
      while (trail.points.length && (!trail.points[0] || trail.points[0].until <= now)) {
        trail.points.shift();
      }
      if (!trail.points.length) {
        this.trails.delete(owner);
        continue;
      }
      const places = trail.points.map(point => point && { at: view.toScreen(point.x, point.y).map((value, side) =>
        value - (side ? view.top : view.left)), light: Math.max(0, (point.until - now) / life) });
      context.lineCap = "round";
      for (const [width, color] of trail.look.hasEdge ? [[10, "#ffffff"], [5, trail.look.color]] : [[5, trail.look.color]]) {
        context.strokeStyle = color;
        places.forEach((place, index) => {
          const before = places[index - 1];
          if (place) {
            context.globalAlpha = Math.min(1, place.light * 1.6);
            context.lineWidth = width * (0.35 + 0.65 * place.light);
            context.beginPath();
            context.moveTo(...(before || place).at);
            context.lineTo(place.at[0] + (before ? 0 : 0.1), place.at[1]);
            context.stroke();
          }
        });
      }
      context.globalAlpha = 1;
      this.drawName(context, trail.look, places.at(-1));
    }
    this.trails.size && requestAnimationFrame(() => view.invalidate());
  }

  drawName(context, { hasName, name, color }, last) {
    if (!hasName || !last) {
      return;
    }
    const [x, y] = last.at;
    context.font = "600 12px system-ui, sans-serif";
    context.textAlign = "left";
    const width = context.measureText(name).width + 12;
    context.fillStyle = color;
    context.beginPath();
    context.roundRect(x + 12, y + 10, width, 20, 6);
    context.fill();
    context.fillStyle = "#ffffff";
    context.fillText(name, x + 18, y + 24);
  }
}
