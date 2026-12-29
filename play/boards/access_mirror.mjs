// The canvas is one picture for a screen reader. Here every object on the screen gets an invisible button with a name in the same place:
// VoiceOver and TalkBack walk through them with a finger, voice control finds them by name. The mouse and the finger go through to the
// canvas.
import { isWidget, TRAITS } from "./shared/objects.mjs";
import { describeAloud } from "./shared/accessibility.mjs";
import { boundsOf, touches } from "./shared/geometry.mjs";
import { element } from "./dom.mjs";

const SETTLE_MS = 350;
const SHOWN = 150;
const SMALLEST = 24;

export class SpokenMirror {
  constructor(screen) {
    this.screen = screen;
    this.nodes = new Map();
    this.layer = element("div", { class: "mirror", role: "group", "aria-label": "Объекты на экране" });
    screen.canvas.after(this.layer);
    this.camera = null;
    this.isOld = true;
    screen.store.addEventListener("objects", () => {
      this.isOld = true;
      this.plan();
    }, { signal: screen.stop.signal });
  }

  close() {
    clearTimeout(this.timer);
  }

  // After a frame. While the board moves nothing is touched: the names come when the camera stands still.
  place() {
    if (this.camera !== this.screen.view.camera) {
      this.camera = this.screen.view.camera;
      this.isOld = true;
      this.plan();
    }
  }

  plan() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fill(), SETTLE_MS);
  }

  fill() {
    const { store, view, tools } = this.screen;
    if (tools.action || view.isZooming) {
      this.plan();
      return;
    }
    if (!this.isOld) {
      return;
    }
    this.isOld = false;
    const area = view.visibleArea;
    const { zoom } = view.camera;
    const shown = view.layers().filter(object => object.type !== "comment" && Number.isFinite(object.x) && object.type !== "connector"
      && touches(boundsOf(object), area)).slice(-SHOWN);
    const old = this.nodes;
    this.nodes = new Map();
    for (const object of shown) {
      const node = old.get(object.id) || element("div", { role: "button", tabindex: "-1", "data-spoken": object.id,
        onclick: () => this.press(object.id) });
      const [left, top] = view.toScreen(object.x, object.y);
      node.style.cssText = `left:${left - view.left}px;top:${top - view.top}px;width:${Math.max(SMALLEST, object.width * zoom)}px;`
        + `height:${Math.max(SMALLEST, object.height * zoom)}px`;
      const name = describeAloud(object, store.objects);
      if (node.getAttribute("aria-label") !== name) {
        node.setAttribute("aria-label", name);
      }
      this.nodes.set(object.id, node);
    }
    old.forEach((node, id) => this.nodes.has(id) || node.remove());
    // The order of reading: the canvas has no other one.
    const inOrder = shown.sort((first, second) => Math.round((first.y - second.y) / 80) || first.x - second.x).map(object =>
      this.nodes.get(object.id));
    inOrder.forEach((node, index) => this.layer.children[index] === node
      || this.layer.insertBefore(node, this.layer.children[index] || null));
    this.showChosen();
  }

  showChosen() {
    const { selection } = this.screen.tools;
    this.nodes.forEach((node, id) => node.setAttribute("aria-pressed", String(selection.has(id))));
  }

  // The first press chooses, the second one opens or writes, the same as two presses on the canvas.
  press(id) {
    const { store, tools } = this.screen;
    const object = store.objects.get(id);
    if (!object) {
      return;
    }
    if (!tools.selection.has(id)) {
      tools.select([id]);
    } else if (TRAITS.opened.includes(object.type)) {
      this.screen.openLink(object);
    } else if (!isWidget(object)) {
      tools.edit(id);
    }
  }
}
