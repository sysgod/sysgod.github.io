// A prototype at work, over the whole window: the pressed part leads to its screen, fields are written in, sliders slide. The same sheets as
// in the file HTML (shared/proto_page.mjs), built here as nodes: words of people never become markup.
import { PAGE_TAGS, pageOf, SHOW_CSS } from "./shared/proto_page.mjs";
import { shownThings } from "./shared/proto_screens.mjs";
import { viewOf } from "./shared/proto_devices.mjs";
import { element, iconButton, toast } from "./dom.mjs";

const PICTURES_WAIT_MS = 6000;
const HINT_MS = 900;
const drawings = new DOMParser();

function build(tree) {
  if (typeof tree === "string") {
    return document.createTextNode(tree);
  }
  if (tree.svg) {
    return document.importNode(drawings.parseFromString(tree.svg, "image/svg+xml").documentElement, true);
  }
  if (!PAGE_TAGS.includes(tree.tag)) {
    throw new Error(`no such tag: ${tree.tag}`);
  }
  const node = document.createElement(tree.tag);
  Object.entries(tree.look).forEach(([name, value]) => node.setAttribute(name, value));
  node.append(...tree.children.map(build));
  return node;
}

// Pictures first, the show after them; what is late takes its place when it comes, what is lost leaves a grey field.
async function loadPictures(files, read, known) {
  await Promise.all(files.filter(file => !known.has(file)).map(async file => {
    const blob = await read(file).catch(() => null);
    blob && known.set(file, URL.createObjectURL(blob));
  }));
}

export class PrototypeShow {
  // read(file) -> Blob; objects() -> Map as it is now; bar: more buttons; onClose: null = the show is the whole page.
  constructor({ prototype, objects, read, start = "", onClose = null, more = [] }) {
    Object.assign(this, { id: prototype, objects, read, onClose, pictures: new Map(), past: [], current: start });
    this.stop = new AbortController();
    this.name = element("b", { class: "showname", "aria-live": "polite" });
    this.back = iconButton("back", "На прошлый экран (←)", () => this.goBack(), { "data-action": "show-back" });
    this.stage = element("div", { class: "protostage" });
    this.node = element("section", { class: "protoshow", "aria-label": "Просмотр прототипа" }, element("header", { class: "protobar" }, this.back,
      iconButton("undo", "С начала (R)", () => this.restart(), { "data-action": "show-restart" }), this.name, element("span", { class: "grow" }), more,
      iconButton("fit", "Во весь экран монитора", () => (document.fullscreenElement ? document.exitFullscreen() : this.node.requestFullscreen()),
        { "data-action": "show-whole" }),
      onClose ? iconButton("close", "Закончить (Esc)", () => this.close(), { "data-action": "show-close" }) : null),
    element("style", {}, SHOW_CSS), this.stage);
    const { signal } = this.stop;
    addEventListener("resize", () => this.fit(), { signal });
    addEventListener("keydown", event => this.key(event), { signal, capture: true });
    this.stage.addEventListener("click", event => this.press(event), { signal });
  }

  get prototype() {
    return this.objects().get(this.id);
  }

  async open(host) {
    host.append(this.node);
    this.stage.append(element("p", { class: "muted" }, "Открываю экраны…"));
    await Promise.race([this.loadMore(), new Promise(resolve => setTimeout(resolve, PICTURES_WAIT_MS))]);
    if (!this.stop.signal.aborted) {
      this.draw();
    }
    return this;
  }

  async loadMore() {
    const things = shownThings(this.prototype, this.objects());
    const files = [...new Set(things.map(thing => thing.file).filter(Boolean))];
    const before = this.pictures.size;
    await loadPictures(files, this.read, this.pictures);
    if (this.sheets && this.pictures.size > before && !this.stop.signal.aborted) {
      this.draw();
    }
  }

  draw() {
    const { prototype } = this;
    this.seen = shownThings(prototype, this.objects());
    const page = pageOf(prototype, this.objects(), { pictures: this.pictures, idOf: id => `sheet_${id}`, goalOf: goal => `#${goal}`, hasHands: true });
    this.first = page.first;
    this.titles = new Map(page.list.map(({ id, title }) => [id, title]));
    this.sheets = new Map(page.screens.map(tree => [tree.look["data-screen"], build(tree)]));
    this.stage.replaceChildren(...this.sheets.values());
    if (!this.sheets.size) {
      this.stage.append(element("div", { class: "state" }, element("h1", {}, "Здесь пока нет экранов"), element("p", {}, "Добавьте экран на доске, и его можно будет посмотреть.")));
    }
    this.current = this.sheets.has(this.current) ? this.current : this.first;
    this.show("none");
  }

  // Somebody works on the prototype while it is shown: the screen stays, only its look is new.
  changed() {
    const { prototype } = this;
    if (!prototype) {
      toast("Прототип убрали с доски");
      this.onClose ? this.close() : null;
      return;
    }
    const now = shownThings(prototype, this.objects());
    if (this.sheets && (this.drawn !== prototype || now.length !== this.seen.length || now.some((thing, index) => thing !== this.seen[index]))) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.drawn = prototype;
        this.draw();
        this.loadMore();
      }, 300);
    }
  }

  fit() {
    const sheet = this.sheets?.get(this.current);
    if (!sheet) {
      return;
    }
    const { width, height } = viewOf(this.objects().get(this.current));
    const edge = this.stage.clientWidth < 700 ? 0 : 24;
    const one = Math.min((this.stage.clientWidth - edge) / width, (this.stage.clientHeight - edge) / height);
    sheet.style.setProperty("--one", `${Math.max(0.05, one)}px`);
  }

  show(way, isBack = false) {
    this.sheets.forEach((sheet, id) => {
      sheet.hidden = id !== this.current;
      sheet.classList.remove("way-fade", "way-slide", "way-rise", "is-back");
    });
    const sheet = this.sheets.get(this.current);
    if (sheet) {
      sheet.classList.toggle("is-back", isBack);
      way !== "none" && sheet.classList.add(`way-${way}`);
      sheet.scrollTop = isBack ? sheet.scrollTop : 0;
    }
    this.name.textContent = this.titles.get(this.current) || "";
    this.back.disabled = !this.past.length;
    this.fit();
  }

  go(goal, way = "none") {
    if (goal === "back") {
      this.goBack();
    } else if (this.sheets.has(goal) && goal !== this.current) {
      this.past.push([this.current, way]);
      this.current = goal;
      this.show(way);
    }
  }

  goBack() {
    const [id, way] = this.past.pop() || [];
    if (id && this.sheets.has(id)) {
      this.current = id;
      this.show(way, true);
    }
  }

  restart() {
    this.past = [];
    this.current = this.first;
    this.draw();
  }

  press(event) {
    const link = event.target.closest("a[href]");
    if (link) {
      event.preventDefault();
      this.go(link.getAttribute("href").slice(1), link.dataset.way);
      return;
    }
    const step = event.target.closest("[data-step]");
    if (step) {
      const input = step.parentElement.querySelector("input");
      input.value = String(Math.max(0, (Number(input.value) || 0) + Number(step.dataset.step)));
      return;
    }
    // A press that leads nowhere shows what does lead somewhere.
    if (!event.target.closest("label, input, textarea, select")) {
      this.stage.classList.add("shows-links");
      clearTimeout(this.hint);
      this.hint = setTimeout(() => this.stage.classList.remove("shows-links"), HINT_MS);
    }
  }

  key(event) {
    if (document.querySelector(".layer, .menu")) {
      return;
    }
    const isTyping = event.target.closest?.("input, textarea, select");
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      isTyping ? event.target.blur() : this.onClose && this.close();
      return;
    }
    if (!isTyping && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.key === "ArrowLeft" && this.goBack();
      event.code === "KeyR" && this.restart();
    }
    // Keys of the board must not work on what is hidden under the show.
    event.stopPropagation();
  }

  close() {
    if (this.stop.signal.aborted) {
      return;
    }
    this.stop.abort();
    clearTimeout(this.timer);
    this.pictures.forEach(address => URL.revokeObjectURL(address));
    document.fullscreenElement === this.node && document.exitFullscreen();
    this.node.remove();
    this.onClose?.();
  }
}
