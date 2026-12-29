// More hands of the block "canvas": letters pulled by a corner, a long paste that becomes a document, stickies that become a part of a
// widget, a board cleaned for the next time.
import { blocksFromMarkdown } from "./shared/doc_markdown.mjs";
import { boundsOf, turnPoint } from "./shared/geometry.mjs";
import { makeDoc } from "./shared/doc_make.mjs";
import { DEFAULTS, topLayer } from "./shared/objects.mjs";
import { textHeight } from "./shared/draw.mjs";
import { INTO, intoWidget, mayGoInto, resetChanges, WITH_TAGS } from "./shared/things.mjs";

const LONG_PASTE = 1500;
const [SMALLEST_LETTERS, LARGEST_LETTERS] = [6, 400];
const NARROWEST = 30;

export const withThings = Base => class extends Base {
  // ---------------------------------------------------------------- a text: a corner changes the letters, a side changes the width

  handles(kind) {
    const list = super.handles(kind);
    const [object] = this.selected;
    if (!list.length || this.selection.size !== 1 || object.type !== "text" || object.locked) {
      return list;
    }
    const middle = object.y + object.height / 2;
    return [...["left", "right"].map(side => {
      const point = [side === "left" ? object.x : object.x + object.width, middle];
      const [x, y] = this.view.toScreen(...(object.angle ? turnPoint(object, ...point) : point));
      return { x, y, isRound: true, isSide: true, cursor: "ew-resize", begin: start => this.beginTextWidth(start, object, side) };
    }), ...list];
  }

  beginResize(start, objects, bounds, horizontal, vertical) {
    const [object] = objects;
    return objects.length === 1 && object.type === "text" ? this.beginTextSize(start, object, horizontal, vertical)
      : super.beginResize(start, objects, bounds, horizontal, vertical);
  }

  // shape(along, across) -> { width, textSize }; the opposite side stays where it is on the board.
  beginText(start, object, horizontal, vertical, shape) {
    const angle = (object.angle || 0) * Math.PI / 180;
    let set = null;
    return {
      move: ({ world }) => {
        const [pullX, pullY] = [world[0] - start.world[0], world[1] - start.world[1]];
        const along = (pullX * Math.cos(angle) + pullY * Math.sin(angle)) * (horizontal === "left" ? -1 : 1);
        const across = (pullY * Math.cos(angle) - pullX * Math.sin(angle)) * (vertical === "top" ? -1 : 1);
        const next = shape(along, across);
        const height = textHeight({ ...object, ...next });
        const halfX = (next.width - object.width) / 2 * (horizontal === "left" ? -1 : 1);
        const halfY = (height - object.height) / 2 * (vertical === "top" ? -1 : 1);
        set = { ...next, height, x: Math.round(object.x + object.width / 2 + halfX * Math.cos(angle) - halfY * Math.sin(angle)
          - next.width / 2),
          y: Math.round(object.y + object.height / 2 + halfX * Math.sin(angle) + halfY * Math.cos(angle) - height / 2) };
        this.store.preview([{ id: object.id, set }]);
      },
      finish: () => {
        this.store.dropPreview();
        set && this.store.edit([{ id: object.id, set }]);
      },
      cancel: () => this.store.dropPreview(),
    };
  }

  beginTextSize(start, object, horizontal, vertical) {
    const size = object.textSize || DEFAULTS.text.textSize;
    return this.beginText(start, object, horizontal, vertical, (along, across) => {
      const scale = Math.max((object.width + along) / object.width, (object.height + across) / object.height, 0.05);
      const textSize = Math.max(SMALLEST_LETTERS, Math.min(LARGEST_LETTERS, Math.round(size * scale)));
      return { textSize, width: Math.max(NARROWEST, Math.round(object.width * textSize / size)) };
    });
  }

  beginTextWidth(start, object, side) {
    return this.beginText(start, object, side, "bottom", along => ({ width: Math.max(NARROWEST, Math.round(object.width + along)) }));
  }

  // ---------------------------------------------------------------- a long paste is a document

  makeLongDoc(words, [x, y]) {
    const { doc } = makeDoc({ blocks: blocksFromMarkdown(words), title: words.trim().split("\n")[0].replace(/^#+\s*/, "").slice(0, 80) });
    const placed = { ...doc, x: Math.round(x), y: Math.round(y), z: topLayer(this.store.objects.values()) + 1 };
    this.store.add([placed]);
    this.select([placed.id]);
    this.emit("hint", { text: "Длинный текст стал документом" });
    return placed;
  }

  pasteText(text) {
    if (text.length > LONG_PASTE && !/^https?:\/\/\S+$/.test(text)) {
      const [x, y] = this.pastePoint();
      const { width, height } = DEFAULTS.doc;
      this.makeLongDoc(text, [x - width / 2, y - height / 2]);
      return;
    }
    super.pasteText(text);
  }

  // The same while words of a sticky are typed: the sticky stays as it was, the document lies beside it.
  pasteLong(event, area) {
    const words = event.detail;
    if (words.length <= LONG_PASTE) {
      return;
    }
    event.preventDefault();
    const object = this.store.objects.get(this.editing.id);
    this.commitText();
    const box = boundsOf(object);
    area.isHeld = false;
    this.makeLongDoc(words, [box.x + box.width + 40, box.y]);
  }

  // ---------------------------------------------------------------- stickies become rows, branches, cards; tags; a clean board

  // The kinds of widgets the chosen things may go into; a chosen widget takes them, without one a new widget stands in their place.
  intoKinds() {
    const { selected } = this;
    const targets = selected.filter(object => INTO[object.type] && !object.locked);
    const isFit = selected.some(mayGoInto) && selected.every(object => mayGoInto(object) || targets.includes(object));
    return !isFit || targets.length > 1 ? [] : targets.length ? [targets[0].type] : Object.keys(INTO);
  }

  turnInto(type) {
    const { selected } = this;
    const { id, changes } = intoWidget(type, selected, this.store.objects, selected.find(object => object.type === type) || null);
    this.store.edit(changes);
    this.select([id]);
  }

  turnTag(tag) {
    const things = this.selected.filter(object => WITH_TAGS.includes(object.type) && !object.locked);
    const isOnAll = things.every(object => (object.tags || []).includes(tag));
    const [name] = tag.split("|");
    this.store.edit(things.map(object => {
      const others = (object.tags || []).filter(entry => entry.split("|")[0] !== name);
      const next = isOnAll ? others : [...others, tag].slice(-12);
      return { id: object.id, set: { tags: next.length ? next : null } };
    }));
  }

  // -> how many things were cleaned
  resetContent(parts) {
    const { objects } = this.store;
    const chosen = this.selection.size ? this.gather() : [...objects.values()];
    const changes = resetChanges(chosen, parts);
    changes.length && this.store.edit(changes);
    return changes.length;
  }
};
