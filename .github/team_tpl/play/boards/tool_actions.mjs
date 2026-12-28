// Actions of buttons, menus and keys on the chosen objects: delete, copy, paste, align, layers, groups, locks, votes.
import { BOARD_RULES, isSolid, isWidget, MAX_VOTES, newObjectId, reactorOf, shortText, topLayer, voterOf } from "./shared/objects.mjs";
import { alignObjects, boundsOf, distributeObjects, holdsPoint, looseEnds, touches, uniteBounds } from "./shared/geometry.mjs";
import { carriedWith, shiftChanges, tidyPlaces } from "./shared/layout.mjs";
import { embedOf } from "./shared/embeds.mjs";
import { kindOfMermaid } from "./shared/mermaid.mjs";
import { rowsOf } from "./shared/widget_table.mjs";
import { describeWidget } from "./shared/widgets.mjs";
import { picturesIn } from "./pictures.mjs";
import { linesIn } from "./tool_look.mjs";

const COPY_TYPE = "application/x-studio-boards";
// What another program gets: a table as rows for Excel, a mind map as a list with indents.
function wordsOf(object) {
  if (object.type === "table") {
    return rowsOf(object).map(row => row.map(text => (/[\t\n"]/.test(text) ? `"${text.replace(/"/g, "\"\"")}"`
      : text)).join("\t")).join("\n");
  }
  return object.type === "chart" ? object.text : isWidget(object) ? describeWidget(object).join("\n") : object.text;
}

export const isTyping = target => !!target?.closest?.("input, textarea, select, [contenteditable]");

export const withActions = Base => class extends Base {
  remove() {
    if (!this.store.canEdit) {
      return;
    }
    this.part = null;
    const chosen = this.selected;
    const free = chosen.filter(object => !object.locked);
    if (chosen.length && !free.length) {
      this.emit("hint", { text: "Закреплено замком. Сначала снимите замок" });
      return;
    }
    const ids = free.map(object => object.id);
    if (!ids.length) {
      return;
    }
    const gone = new Set(ids);
    const outside = [...this.store.objects.values()].filter(object => gone.has(object.frame) && !gone.has(object.id));
    this.store.edit([...looseEnds(ids, this.store.objects), ...outside.map(object => ({ id: object.id, set: { frame: null } })),
      ...ids.map(id => ({ id, set: { deleted: true } }))]);
    this.select([]);
    this.emit("removed", { count: ids.length });
  }

  // Everything a copy needs: the chosen, what lies in chosen frames and the connectors between them.
  gather() {
    const ids = carriedWith(this.selection, this.store.objects);
    for (const object of this.store.objects.values()) {
      if (object.type === "connector" && ids.has(object.fromId) && ids.has(object.toId)) {
        ids.add(object.id);
      }
    }
    return [...ids].map(id => this.store.objects.get(id)).filter(object => object && !["comment", "reply"].includes(object.type));
  }

  insert(originals, { x: shiftX, y: shiftY }) {
    const names = new Map(originals.map(object => [object.id, newObjectId()]));
    const groups = new Map();
    const layer = topLayer(this.store.objects.values()) + 1;
    const copies = originals.map((original, index) => {
      const copy = Object.fromEntries(Object.entries(original)
        .filter(([name]) => !voterOf(name) && !reactorOf(name)
          && !["author", "authorName", "created", "item", "locked", "lockedBy"].includes(name)));
      copy.id = names.get(original.id);
      copy.z = layer + index;
      for (const link of ["fromId", "toId", "frame"]) {
        if (copy[link]) {
          const known = names.get(copy[link]);
          if (known) {
            copy[link] = known;
          } else {
            delete copy[link];
          }
        }
      }
      if (copy.group) {
        groups.set(copy.group, groups.get(copy.group) || newObjectId());
        copy.group = groups.get(copy.group);
      }
      if (copy.groups) {
        copy.groups = copy.groups.map(group => groups.get(group) || groups.set(group, newObjectId()).get(group));
      }
      return copy;
    }).filter(copy => copy.type !== "connector" || ((copy.fromId || Number.isFinite(copy.fromX))
      && (copy.toId || Number.isFinite(copy.toX))));
    const map = new Map(copies.map(copy => [copy.id, copy]));
    shiftChanges(new Set(map.keys()), shiftX, shiftY, map).forEach(({ id, set }) => map.set(id, { ...map.get(id), ...set }));
    const world = new Map([...this.store.objects, ...map]);
    const homeless = [...map.values()].filter(copy => !copy.frame).map(copy => copy.id);
    this.membership(homeless, world).forEach(({ id, set }) => map.set(id, { ...map.get(id), ...(set.frame ? set : {}) }));
    this.store.add([...map.values()]);
    this.select(map.keys(), { isAlone: true });
    return [...map.values()];
  }

  duplicate({ shift = BOARD_RULES.gap } = {}) {
    if (this.store.canEdit && this.selection.size) {
      this.insert(this.gather(), { x: shift, y: shift });
    }
  }

  copy(event) {
    if (isTyping(event.target) || !this.selection.size || String(getSelection())) {
      return false;
    }
    const objects = this.gather();
    this.pasteCount = 0;
    this.memory = JSON.stringify(objects);
    if (event.clipboardData) {
      event.preventDefault();
      event.clipboardData.setData(COPY_TYPE, this.memory);
      event.clipboardData.setData("text/plain", objects.map(wordsOf).filter(Boolean).join("\n")
        || shortText(objects[0]));
    }
    return true;
  }

  paste(event) {
    if (isTyping(event.target) || !this.store.canEdit) {
      return;
    }
    event.preventDefault();
    const pictures = picturesIn(event.clipboardData);
    const own = event.clipboardData.getData(COPY_TYPE);
    const text = event.clipboardData.getData("text/plain").trim();
    if (own) {
      this.pasteObjects(own);
    } else if (pictures.length) {
      this.emit("pictures", { pictures, world: this.pastePoint() });
    } else if (text) {
      this.pasteText(text);
    }
  }

  pasteObjects(json) {
    let objects;
    try {
      objects = JSON.parse(json);
    } catch (error) {
      return;
    }
    this.pasteCount += 1;
    const bounds = uniteBounds(objects.filter(isSolid).map(boundsOf));
    const isNear = bounds && touches(bounds, this.view.visibleArea);
    const step = BOARD_RULES.gap * this.pasteCount;
    const center = this.view.visibleArea;
    const shift = isNear || !bounds ? { x: step, y: step }
      : { x: center.x + center.width / 2 - bounds.x - bounds.width / 2, y: center.y + center.height / 2 - bounds.y - bounds.height / 2 };
    this.insert(objects, shift);
  }

  pastePoint() {
    const { cursor } = this.store;
    const area = this.view.visibleArea;
    return cursor && holdsPoint(area, ...cursor) ? cursor : [area.x + area.width / 2, area.y + area.height / 2];
  }

  pasteText(text) {
    const point = this.pastePoint();
    if (kindOfMermaid(text)) {
      this.emit("scheme", { text });
      return;
    }
    const code = text.match(/^(?:https?:\/\/\S*item\/)?([A-Za-z]-\d+(?:\.\d+)?)$/);
    if (code) {
      this.create("card", point, { code: code[1].toUpperCase() });
    } else if (/^https?:\/\/\S+$/.test(text)) {
      this.addAddress(text, point);
    } else {
      this.create("sticky", point, { text: text.slice(0, 5000) }, { isTyped: false });
      const lines = linesIn(text);
      if (lines.length > 1) {
        this.emit("pastedlines", { count: lines.length });
      }
    }
  }

  // A page that can open right here becomes a card that opens it; any other address becomes a card of a link.
  addAddress(address, point, text = "") {
    const site = embedOf(address);
    const type = site ? "embed" : "link";
    const { id } = this.create(type, point, { url: address.slice(0, 2000), ...(text ? { text } : {}),
      ...(site ? { name: site.name } : {}) },
      { isTyped: false });
    if (!text) {
      this.emit("linked", { id });
    }
  }

  align(how) {
    this.arrangeBy(objects => alignObjects(objects, how));
  }

  distribute(axis) {
    this.arrangeBy(objects => distributeObjects(objects, axis));
  }

  tidy() {
    this.arrangeBy(objects => {
      const bounds = uniteBounds(objects.map(boundsOf));
      const places = tidyPlaces(objects, "grid");
      return Object.fromEntries([...places].map(([id, place]) => [id, { x: bounds.x + place.x, y: bounds.y + place.y }]));
    });
  }

  // Frames take their contents along when they are aligned.
  arrangeBy(plan) {
    const objects = this.selected.filter(object => isSolid(object) && !object.locked);
    const inside = new Set(objects.filter(object => objects.some(frame => frame.id === object.frame)).map(object => object.id));
    const free = objects.filter(object => !inside.has(object.id));
    if (free.length < 2) {
      return;
    }
    let world = new Map(this.store.objects);
    const collected = new Map();
    for (const [id, place] of Object.entries(plan(free))) {
      const object = world.get(id);
      const changes = shiftChanges(carriedWith([id], new Map([...world].map(([key, value]) => [key, { ...value, group: undefined }]))),
        (place.x ?? object.x) - object.x, (place.y ?? object.y) - object.y, world);
      world = new Map(world);
      changes.forEach(change => {
        world.set(change.id, { ...world.get(change.id), ...change.set });
        collected.set(change.id, { ...collected.get(change.id), ...change.set });
      });
    }
    this.saveMoved([...collected].map(([id, set]) => ({ id, set })), new Set(collected.keys()));
  }

  order(direction) {
    const layers = [...this.store.objects.values()].map(object => object.z || 0);
    const chosen = [...this.selected].sort((first, second) => (first.z || 0) - (second.z || 0));
    const base = direction > 0 ? Math.max(0, ...layers) + 1 : Math.min(0, ...layers) - chosen.length;
    this.store.edit(chosen.map((object, index) => ({ id: object.id, set: { z: base + index } })));
  }

  vote(object, step) {
    if (!object || !this.store.canDiscuss || ["connector", "comment", "pen"].includes(object.type)) {
      return;
    }
    const name = `votes.${this.store.me.id}`;
    const count = Math.max(0, Math.min(MAX_VOTES, (object[name] || 0) + step));
    this.store.edit([{ id: object.id, set: { [name]: count || null } }]);
  }

  nudge(x, y) {
    const ids = carriedWith(this.selected.filter(object => !object.locked).map(object => object.id), this.store.objects);
    if (ids.size) {
      this.saveMoved(shiftChanges(ids, x, y, this.store.objects), ids);
    }
  }
};
