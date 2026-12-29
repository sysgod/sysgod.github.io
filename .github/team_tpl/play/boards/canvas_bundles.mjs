// The hands for bundles (shared/bundles.mjs) and for a stack of clean stickies.
import { HEADING } from "./shared/cluster.mjs";
import { bundlesOf, mayLieInBundle, newBundle } from "./shared/bundles.mjs";
import { boundsOf, uniteBounds } from "./shared/geometry.mjs";
import { frameAt } from "./shared/layout.mjs";
import { changeFor, createObject, topLayer } from "./shared/objects.mjs";
import { STACK_EDGE } from "./shared/draw_canvas.mjs";

export const withBundles = Base => class extends Base {
  get bundled() {
    return this.selected.filter(object => mayLieInBundle(object) && !object.locked);
  }

  // The chosen things under one name. The name is asked at once.
  bundle() {
    const members = this.bundled;
    if (!members.length) {
      return;
    }
    const { objects } = this.store;
    const holder = frameAt(uniteBounds(members.map(boundsOf)), objects, { type: "bundle" });
    const { bundle, changes } = newBundle("Группа", members, objects, { frame: holder?.id });
    this.store.edit([changeFor(bundle), ...changes]);
    this.select([bundle.id]);
    this.edit(bundle.id);
  }

  get sortedHeadings() {
    return this.selected.filter(object => object.type === "text" && object.name === HEADING);
  }

  // Columns with headings, just sorted, become bundles: every heading takes what stands under it.
  bundleSorted() {
    const headings = this.sortedHeadings.sort((first, second) => second.x - first.x);
    const notes = this.bundled.filter(object => object.name !== HEADING);
    const groups = new Map(headings.map(heading => [heading, []]));
    for (const note of notes.sort((first, second) => first.y - second.y || first.x - second.x)) {
      groups.get(headings.find(heading => heading.x <= note.x + 1))?.push(note);
    }
    const named = [...groups].reverse().filter(([, members]) => members.length)
      .map(([heading, members]) => [heading.text.replace(/ · \d+$/, ""), members]);
    if (!named.length) {
      return;
    }
    const { x, y } = uniteBounds(headings.map(boundsOf));
    const { bundles, changes } = bundlesOf(named, this.store.objects, { x, y, frame: headings[0].frame });
    this.store.edit([...headings.map(({ id }) => ({ id, set: { deleted: true } })), ...bundles.map(changeFor), ...changes]);
    this.select(bundles.map(({ id }) => id));
  }

  unbundle() {
    const ids = new Set(this.selected.filter(object => object.type === "bundle" && !object.locked).map(({ id }) => id));
    const members = [...this.store.objects.values()].filter(object => ids.has(object.frame));
    this.store.edit([...members.map(({ id, frame }) => ({ id, set: { frame: this.store.objects.get(frame).frame ?? null } })),
      ...[...ids].map(id => ({ id, set: { deleted: true } }))]);
    this.select(members.map(({ id }) => id));
  }

  // ---------------------------------------------------------------- a stack

  sheetFrom(stack, [x, y]) {
    return createObject("sticky", { color: stack.color, width: stack.width, height: stack.width,
      z: topLayer(this.store.objects.values()) + 1,
      x: Math.round(x - stack.width / 2), y: Math.round(y - stack.width / 2) });
  }

  // For the keyboard and for a finger: the top sheet lies down beside the stack.
  takeSheet(stack) {
    const place = this.freePoint("sticky", { width: stack.width, height: stack.width },
      [stack.x + stack.width * 1.7, stack.y + stack.height / 2]);
    const sheet = this.sheetFrom(stack, place);
    this.place(sheet);
    this.select([sheet.id]);
    this.edit(sheet.id);
  }

  // The top sheet comes off under the hand; the lower edge moves the stack itself.
  beginInside(start, object) {
    const isWhole = start.event.shiftKey || start.event.altKey || (this.selection.size > 1 && this.selection.has(object.id));
    if (object.type !== "stack" || isWhole || start.world[1] > object.y + object.height - STACK_EDGE) {
      return super.beginInside(start, object);
    }
    let sheet = null;
    return {
      move: ({ world }) => {
        const place = this.sheetFrom(object, world);
        sheet = sheet ? { ...sheet, x: place.x, y: place.y } : place;
        this.store.preview([{ id: sheet.id, set: sheet }]);
      },
      finish: () => {
        this.store.dropPreview();
        if (sheet) {
          this.place(sheet);
          this.select([sheet.id]);
        }
      },
      cancel: () => this.store.dropPreview(),
      click: point => this.tap(point, start),
    };
  }
};
