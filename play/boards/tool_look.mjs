// How chosen things look and what they are: size of a sticky, tags, reactions, another type, the look carried from one thing to another,
// many stickies from many lines, stickies sorted into groups.
import { BOARD_RULES, changeFor, createObject, DEFAULTS, topLayer, TRAITS } from "./shared/objects.mjs";
import { boundsOf, touches, uniteBounds } from "./shared/geometry.mjs";
import { groupsOf, HEADING, layGroups } from "./shared/cluster.mjs";
import { textHeight } from "./shared/draw.mjs";
import { turnReaction } from "./shared/emoji.mjs";

export const WRITTEN = TRAITS.written;
export const STICKY_SIZES = {
  small: { label: "Маленький", width: 140, height: 140 }, medium: { label: "Обычный", width: 200, height: 200 },
  large: { label: "Большой", width: 300, height: 300 }, wide: { label: "Широкий", width: 320, height: 200 },
};
const TEXT_LOOK = ["textSize", "bold", "italic", "underline", "strike", "font", "align", "highlight", "bullets"];
const LOOK_OF = {
  sticky: ["color", "textColor", "valign", "opacity", ...TEXT_LOOK], text: ["color", "opacity", ...TEXT_LOOK],
  shape: ["color", "textColor", "valign", "opacity", "strokeColor", "stroke", "lineWidth", ...TEXT_LOOK],
  frame: ["color", "strokeColor", "stroke", "lineWidth"], pen: ["color", "lineWidth", "opacity"],
  connector: ["color", "lineWidth", "stroke", "style", "fromEnd", "toEnd", "textSize", "jumps", "opacity"],
};
const CHANGES_HEIGHT = ["textSize", "bold", "bullets", "text", "font"];
const LINE_MARK = /^\s*(?:[-*•]|\d+[.)])\s*/;
const MOST_NOTES = 200;

export const linesIn = text => text.split("\n").map(line => line.replace(LINE_MARK, "").trim()).filter(Boolean).slice(0, MOST_NOTES);

export const withLook = Base => class extends Base {
  change(set, accepts = () => true) {
    this.store.edit(this.selected.filter(object => accepts(object) && !object.locked).map(object => {
      const next = { ...set };
      if (object.type === "text" && CHANGES_HEIGHT.some(field => field in set)) {
        next.height = textHeight({ ...object, ...set });
      }
      return { id: object.id, set: next };
    }));
  }

  // A sticky keeps its middle when it gets another size.
  resizeStickies(name) {
    const { width, height } = STICKY_SIZES[name];
    this.store.edit(this.selected.filter(object => object.type === "sticky" && !object.locked).map(object => ({ id: object.id, set: {
      width, height, x: Math.round(object.x + (object.width - width) / 2), y: Math.round(object.y + (object.height - height) / 2) } })));
  }

  convert(type) {
    const chosen = this.selected.filter(object => WRITTEN.includes(object.type) && object.type !== type && !object.locked);
    this.store.edit(chosen.map(object => {
      const { width, height, ...fresh } = DEFAULTS[type];
      const set = { ...fresh, text: object.text || "", type, shape: fresh.shape ?? null, textSize: fresh.textSize ?? null,
        color: fresh.color ?? null,
        align: fresh.align ?? null, tags: type === "sticky" ? object.tags ?? null : null };
      if (type === "text") {
        set.width = Math.max(object.width, width);
        set.height = textHeight({ ...object, ...set });
      } else if (object.type === "text") {
        Object.assign(set, { width, height });
      } else {
        set.color = object.color ?? set.color;
      }
      return { id: object.id, set };
    }));
  }

  // ---------------------------------------------------------------- the look carried over

  copyLook() {
    const [source] = this.selected;
    if (source && LOOK_OF[source.type]) {
      this.look = { type: source.type, set: Object.fromEntries(LOOK_OF[source.type].map(field => [field, source[field] ?? null])) };
      this.emit("hint", { text: "Вид скопирован. Выберите другие объекты и вставьте: Ctrl+Alt+V" });
    }
  }

  pasteLook() {
    if (!this.look || !this.store.canEdit) {
      return;
    }
    this.store.edit(this.selected.filter(object => LOOK_OF[object.type] && !object.locked).map(object => {
      const fields = LOOK_OF[object.type].filter(field => field in this.look.set);
      const set = Object.fromEntries(fields.map(field => [field, this.look.set[field]]));
      return { id: object.id, set: object.type === "text" ? { ...set, height: textHeight({ ...object, ...set }) } : set };
    }));
  }

  // ---------------------------------------------------------------- tags and reactions

  turnTag(tag) {
    const notes = this.selected.filter(object => object.type === "sticky" && !object.locked);
    const isOnAll = notes.every(note => (note.tags || []).includes(tag));
    const [name] = tag.split("|");
    this.store.edit(notes.map(note => {
      const others = (note.tags || []).filter(entry => entry.split("|")[0] !== name);
      const next = isOnAll ? others : [...others, tag].slice(-12);
      return { id: note.id, set: { tags: next.length ? next : null } };
    }));
  }

  react(object, emoji) {
    if (this.store.canDiscuss && object) {
      this.store.edit([{ id: object.id, set: turnReaction(object, this.store.me.id, emoji) }]);
    }
  }

  // ---------------------------------------------------------------- many stickies

  // look: fields every one of them gets. Returns the new stickies; they lie in a square block in free room near the point.
  addStickies(lines, look = {}, near = null) {
    if (!this.store.canEdit || !lines.length) {
      return [];
    }
    const { width = DEFAULTS.sticky.width, height = DEFAULTS.sticky.height } = look;
    const layer = topLayer(this.store.objects.values());
    const across = Math.ceil(Math.sqrt(lines.length));
    const { gap } = BOARD_RULES;
    const block = { width: across * (width + gap) - gap, height: Math.ceil(lines.length / across) * (height + gap) - gap };
    const [middleX, middleY] = this.freePoint("sticky", block, near);
    const notes = lines.map((text, index) => createObject("sticky", { color: this.options.sticky.color, ...look, width, height, text,
      z: layer + index + 1, x: Math.round(middleX - block.width / 2 + (index % across) * (width + gap)),
      y: Math.round(middleY - block.height / 2 + Math.floor(index / across) * (height + gap)) }));
    const world = new Map([...this.store.objects, ...notes.map(note => [note.id, note])]);
    this.store.edit([...notes.map(changeFor), ...this.membership(notes.map(note => note.id), world)]);
    this.setTool("select");
    this.select(notes.map(note => note.id), { isAlone: true });
    return notes;
  }

  splitLines() {
    const [{ id: _, author: __, authorName: ___, created: ____, group: _____, item: ______, frame: _______, x, y, z: ________, text,
      ...look }] = this.selected;
    this.addStickies(linesIn(text), look, [x + look.width / 2, y + look.height * 2]);
  }

  // Sorted into columns with headings. Sorting again takes the old headings away.
  cluster(by) {
    const notes = this.selected.filter(object => object.type === "sticky" && !object.locked);
    if (notes.length < 2) {
      return;
    }
    const { x, y } = uniteBounds(notes.map(boundsOf));
    const around = uniteBounds(notes.map(boundsOf));
    const reach = { ...around, y: around.y - DEFAULTS.sticky.height };
    const old = [...this.store.objects.values()].filter(object => object.type === "text" && object.name === HEADING
      && touches(boundsOf(object), reach));
    const { places, headings } = layGroups(groupsOf(notes, by), { x, y, z: topLayer(this.store.objects.values()) + 1 });
    const moves = [...places].map(([id, place]) => ({ id, set: place }));
    const world = new Map([...this.store.objects, ...headings.map(heading => [heading.id, heading])]);
    moves.forEach(({ id, set }) => world.set(id, { ...world.get(id), ...set }));
    const ids = [...places.keys(), ...headings.map(heading => heading.id)];
    this.store.edit([...old.map(object => ({ id: object.id, set: { deleted: true } })), ...headings.map(changeFor), ...moves,
      ...this.membership(ids, world)]);
    this.select(ids, { isAlone: true });
  }
};
