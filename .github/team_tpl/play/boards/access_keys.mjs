// A board without a mouse (spec BD-03): walk to the neighbour, into a frame and out, gather several things, change the size, join two of
// them, go along the lines and through the comments. All keys hold Alt, so they never meet the letters of the tools.
import { createObject, DEFAULTS, isSolid, shortText, topLayer, TRAITS } from "./shared/objects.mjs";
import { boundsOf, centerOf, touches } from "./shared/geometry.mjs";
import { describeAloud, nameAloud, summaryAloud } from "./shared/accessibility.mjs";
import { textHeight } from "./shared/draw.mjs";
import { announce } from "./speech.mjs";

const ROW = 80;
const SIDEWAYS_COST = 2;
const SIZE_STEP = 20;
const SMALLEST_SIDE = 20;
const DIRECTION = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const readingOrder = (first, second) => Math.round((first.y - second.y) / ROW) || first.x - second.x;

export class BoardWalker {
  constructor(screen) {
    this.screen = screen;
    this.kept = new Set();
    this.inGroup = "";
    this.current = "";
    this.origin = "";
    this.joining = "";
    this.thread = "";
  }

  get objects() {
    return this.screen.store.objects;
  }

  // The thing the keys start from: the last one reached, as long as it is still chosen.
  get here() {
    const { selection } = this.screen.tools;
    const id = selection.has(this.current) ? this.current : [...selection].pop();
    return this.objects.get(id) || null;
  }

  // The choice was made in another way (a press, Escape): what was kept for the walk is over.
  selected() {
    const { selection } = this.screen.tools;
    if (!selection.size) {
      this.kept.clear();
      this.inGroup = "";
      this.origin = "";
    } else if (!selection.has(this.current)) {
      this.kept.clear();
      this.current = "";
    }
  }

  say(text) {
    announce(text, { isShown: true });
  }

  reach(object, words = "") {
    const { tools, view } = this.screen;
    this.current = object.id;
    tools.select([...this.kept, object.id], { isAlone: !!this.inGroup || object.type === "connector" });
    this.current = object.id;
    const bounds = view.drawingOf(object).bounds || boundsOf(object);
    if (!touches(bounds, view.visibleArea)) {
      view.flyTo(view.cameraFor(bounds, { largest: view.camera.zoom }));
    }
    this.say(`${words}${describeAloud(object, this.objects)}${this.kept.size ? `. Набрано: ${this.screen.tools.selection.size}` : ""}`);
  }

  // Things of the same place: members of the group we are in, or everything in the same frame; a group stands for one thing.
  beside(object) {
    const all = this.screen.view.layers().filter(other => isSolid(other) && other.type !== "comment");
    if (this.inGroup && object?.group === this.inGroup) {
      return all.filter(other => other.group === this.inGroup);
    }
    const frameOf = other => (this.objects.has(other.frame) ? other.frame : "");
    const place = object ? frameOf(object) : "";
    const seen = new Set(object?.group ? [object.group] : []);
    return all.filter(other => frameOf(other) === place).filter(other => {
      if (other.id === object?.id || !other.group) {
        return true;
      }
      const isNew = !seen.has(other.group);
      seen.add(other.group);
      return isNew;
    });
  }

  neighbour(object, [stepX, stepY]) {
    const [fromX, fromY] = centerOf(boundsOf(object));
    let best = null;
    for (const other of this.beside(object).filter(candidate => candidate.id !== object.id)) {
      const [x, y] = centerOf(boundsOf(other));
      const along = (x - fromX) * stepX + (y - fromY) * stepY;
      const across = Math.abs((x - fromX) * stepY) + Math.abs((y - fromY) * stepX);
      const cost = along + across * SIDEWAYS_COST;
      if (along > 1 && (!best || cost < best.cost)) {
        best = { other, cost };
      }
    }
    return best?.other || null;
  }

  go(code, { isKeeping = false } = {}) {
    const from = this.here;
    if (!from) {
      this.toEdge(1);
      return;
    }
    if (!isSolid(from)) {
      this.alongLine();
      return;
    }
    const next = this.neighbour(from, DIRECTION[code]);
    if (!next) {
      this.say("Дальше в эту сторону ничего нет");
      return;
    }
    if (isKeeping) {
      this.kept.add(from.id);
    }
    this.reach(next);
  }

  toEdge(side) {
    const list = this.beside(this.here).sort(readingOrder);
    if (!list.length) {
      this.say("Доска пустая");
      return;
    }
    this.reach(side > 0 ? list[0] : list[list.length - 1]);
  }

  enter() {
    const from = this.here;
    if (!from) {
      this.toEdge(1);
      return;
    }
    if (from.type === "connector") {
      this.alongLine();
      return;
    }
    if (from.type === "frame") {
      const inside = [...this.objects.values()].filter(object => object.frame === from.id && isSolid(object)).sort(readingOrder);
      if (inside.length) {
        this.reach(inside[0], `Внутри рамки «${shortText(from, 40)}», объектов ${inside.length}. `);
      } else {
        this.say("Рамка пустая");
      }
      return;
    }
    if (from.group && !this.inGroup) {
      this.inGroup = from.group;
      const members = this.beside(from).sort(readingOrder);
      this.reach(members[0], `Внутри группы, объектов ${members.length}. `);
      return;
    }
    this.say("Внутрь войти нельзя: это не рамка и не группа");
  }

  leave() {
    const from = this.here;
    if (this.origin && this.objects.has(this.origin) && from?.type === "connector") {
      this.reach(this.objects.get(this.origin), "Обратно. ");
      this.origin = "";
      return;
    }
    if (this.inGroup) {
      this.inGroup = "";
      if (from) {
        this.reach(from, "Вся группа. ");
      }
      return;
    }
    const frame = this.objects.get(from?.frame);
    if (frame) {
      this.reach(frame, "Рамка. ");
    } else {
      this.say("Это верхний уровень доски");
    }
  }

  // Keeps the thing under the keys and lets the walk go on; the second time lets it go.
  keep() {
    const from = this.here;
    if (!from) {
      return;
    }
    if (this.kept.delete(from.id)) {
      this.say(`Больше не держу: ${nameAloud(from, this.objects)}`);
    } else {
      this.kept.add(from.id);
      this.say(`Держу: ${nameAloud(from, this.objects)}. Идите дальше, набранное останется`);
    }
  }

  resize(code) {
    const { tools, store } = this.screen;
    const [stepX, stepY] = DIRECTION[code];
    const changes = tools.selected.filter(object => isSolid(object) && !object.locked && object.type !== "pen").flatMap(object => {
      const width = Math.max(SMALLEST_SIDE, object.width + stepX * SIZE_STEP);
      const height = Math.max(SMALLEST_SIDE, object.height + stepY * SIZE_STEP);
      // A sticky and a picture keep their shape, whichever arrow is pressed.
      const scale = (stepX ? width / object.width : height / object.height);
      const wanted = TRAITS.keepsShape.includes(object.type)
        ? { width: Math.round(object.width * scale), height: Math.round(object.height * scale) }
        : { width, height };
      const set = { x: object.x, y: object.y, ...wanted };
      if (object.type === "text") {
        set.height = textHeight({ ...object, ...set });
      }
      Object.assign(set, tools.sizeOfWidget(object, set, { isAlone: true, horizontal: "right", vertical: "bottom" }));
      return [{ id: object.id, set: Object.fromEntries(Object.entries(set).filter(([field, value]) => object[field] !== value)) }];
    }).filter(({ set }) => Object.keys(set).length);
    if (!changes.length) {
      this.say("Размер этого не меняется");
      return;
    }
    store.edit(changes);
    const { width, height } = store.objects.get(changes[0].id);
    this.say(`Размер ${Math.round(width)} на ${Math.round(height)}`);
  }

  join() {
    const { store, tools } = this.screen;
    const from = this.here;
    if (!from || !isSolid(from)) {
      this.say("Сначала дойдите до объекта, от которого вести линию");
      return;
    }
    const first = this.objects.get(this.joining);
    if (!first || first.id === from.id) {
      this.joining = first ? "" : from.id;
      this.say(first ? "Линия отменена" : `Линия от: ${nameAloud(from, this.objects)}. Дойдите до второго объекта и нажмите Alt + L`);
      return;
    }
    this.joining = "";
    const line = createObject("connector", { ...DEFAULTS.connector, style: tools.options.connector.style, fromId: first.id, toId: from.id,
      z: topLayer(this.objects.values()) + 1 });
    store.add([line]);
    this.say(`Соединено: ${nameAloud(line, this.objects)}`);
  }

  linesOf(id) {
    return [...this.objects.values()].filter(object => object.type === "connector" && (object.fromId === id || object.toId === id))
      .sort((first, second) => (first.z || 0) - (second.z || 0) || (first.id < second.id ? -1 : 1));
  }

  nextLine() {
    const from = this.here;
    if (!from) {
      return;
    }
    if (from.type !== "connector") {
      this.origin = from.id;
    }
    const lines = this.linesOf(this.origin || from.fromId || from.toId);
    if (!lines.length) {
      this.say("У этого объекта нет связей");
      return;
    }
    const index = lines.findIndex(line => line.id === from.id);
    const next = lines[(index + 1) % lines.length];
    this.kept.clear();
    this.reach(next, `Связь ${(index + 1) % lines.length + 1} из ${lines.length}. `);
  }

  alongLine() {
    const line = this.here;
    const far = line.fromId === this.origin || !this.origin ? line.toId : line.fromId;
    const target = this.objects.get(far) || this.objects.get(line.fromId);
    if (target) {
      this.origin = "";
      this.reach(target, "По связи. ");
    } else {
      this.say("Этот конец связи свободный");
    }
  }

  nextComment(step) {
    const threads = [...this.objects.values()].filter(object => object.type === "comment" && !object.resolved)
      .sort((first, second) => (first.created || 0) - (second.created || 0));
    if (!threads.length) {
      this.say("Открытых вопросов нет");
      return;
    }
    const index = threads.findIndex(thread => thread.id === this.thread);
    const next = threads[index < 0 ? (step > 0 ? 0 : threads.length - 1) : (index + step + threads.length) % threads.length];
    this.thread = next.id;
    this.screen.side.open("comments", { thread: next.id });
    this.screen.showObject(next);
    const target = this.objects.get(next.target);
    const answers = [...this.objects.values()].filter(object => object.type === "reply" && object.thread === next.id).length;
    this.say(`Вопрос ${threads.indexOf(next) + 1} из ${threads.length}, ${next.authorName || "без имени"}: ${next.text}`
      + `${target ? `. К объекту: ${nameAloud(target, this.objects)}` : ""}${answers ? `. Ответов: ${answers}` : ""}`);
  }

  commentHere() {
    const from = this.here;
    if (from && isSolid(from)) {
      this.screen.commentOn(from);
    } else {
      this.say("Сначала выберите объект, о котором вопрос");
    }
  }

  // ---------------------------------------------------------------- aloud

  tellChosen() {
    const { selected } = this.screen.tools;
    if (selected.length < 2) {
      this.say(selected.length ? describeAloud(selected[0], this.objects) : "Ничего не выбрано");
      return;
    }
    this.say(`Выбрано объектов: ${selected.length}. ${selected.slice(0, 5).map(object => nameAloud(object, this.objects)).join(". ")}`);
  }

  // Where it stands: beside whom, how far from the left upper corner of the frame or of the board.
  tellPlace() {
    const from = this.here;
    if (!from || !isSolid(from)) {
      this.say("Ничего не выбрано");
      return;
    }
    const names = { ArrowLeft: "слева", ArrowRight: "справа", ArrowUp: "выше", ArrowDown: "ниже" };
    const around = Object.entries(DIRECTION).map(([code, direction]) => [names[code], this.neighbour(from, direction)])
      .filter(([, other]) => other).map(([where, other]) => `${where} ${nameAloud(other, this.objects)}`);
    const list = this.beside(from).sort(readingOrder);
    const frame = this.objects.get(from.frame);
    this.say(`${frame ? `В рамке «${shortText(frame, 40)}», ` : "Вне рамок, "}${list.indexOf(from) + 1} из ${list.length}. `
      + `${around.join(". ") || "Рядом ничего нет"}`);
  }

  tellBoard() {
    this.say(summaryAloud(this.objects, this.screen.store.board.title));
  }
}

const mayEdit = screen => screen.store.canEdit;
const walker = screen => screen.walker;
const arrows = (more, meaning, run, isOn) => Object.keys(DIRECTION).map((code, index) => ({ code, alt: true, ...more, isOn,
  ...(index ? {} : { keys: meaning[0], meaning: meaning[1] }), run: screen => run(walker(screen), code) }));

export const WALK_KEYS = [
  ...arrows({}, ["Alt + стрелки", "к соседнему объекту"], (walk, code) => walk.go(code)),
  ...arrows({ shift: true }, ["Alt + Shift + стрелки", "к соседнему, прежние остаются выбраны"],
    (walk, code) => walk.go(code, { isKeeping: true })),
  ...arrows({ alt: false, ctrl: true, shift: true }, ["Ctrl + Shift + стрелки", "изменить размер"], (walk, code) => walk.resize(code),
    screen => mayEdit(screen) && screen.tools.selection.size > 0),
  { code: "Home", alt: true, keys: "Alt + Home, Alt + End", meaning: "к первому, к последнему", run: screen => walker(screen).toEdge(1) },
  { code: "End", alt: true, run: screen => walker(screen).toEdge(-1) },
  { code: "Enter", alt: true, keys: "Alt + Enter", meaning: "внутрь рамки, группы или по связи", run: screen => walker(screen).enter() },
  { code: "Enter", alt: true, shift: true, keys: "Alt + Shift + Enter", meaning: "обратно наружу", run: screen => walker(screen).leave() },
  { code: "KeyX", alt: true, keys: "Alt + X", meaning: "держать этот объект и идти за следующим", run: screen => walker(screen).keep() },
  { code: "KeyL", alt: true, keys: "Alt + L", meaning: "вести линию: раз на первом, раз на втором", isOn: mayEdit,
    run: screen => walker(screen).join() },
  { code: "KeyK", alt: true, keys: "Alt + K", meaning: "следующая связь объекта", run: screen => walker(screen).nextLine() },
  { code: "KeyN", alt: true, keys: "Alt + N, Alt + Shift + N", meaning: "следующий вопрос, прежний",
    run: screen => walker(screen).nextComment(1) },
  { code: "KeyN", alt: true, shift: true, run: screen => walker(screen).nextComment(-1) },
  { code: "KeyM", alt: true, keys: "Alt + M", meaning: "вопрос к выбранному объекту", isOn: screen => screen.store.canDiscuss,
    run: screen => walker(screen).commentHere() },
  { code: "KeyI", alt: true, keys: "Alt + I", meaning: "прочитать вслух, что выбрано", run: screen => walker(screen).tellChosen() },
  { code: "KeyR", alt: true, keys: "Alt + R", meaning: "прочитать, что рядом", run: screen => walker(screen).tellPlace() },
  { code: "KeyS", alt: true, keys: "Alt + S", meaning: "прочитать, сколько чего на доске", run: screen => walker(screen).tellBoard() },
];
