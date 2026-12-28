// The real page, video or sound of an embed or a file, opened over its card on the canvas. Nothing of another site is asked for before
// somebody presses: the frame is made on the press, sandboxed, and only for the sites of shared/embeds.mjs.
import { embedOf } from "./shared/embeds.mjs";
import { shortText } from "./shared/objects.mjs";
import { readPicture } from "./api.mjs";
import { element, iconButton, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";

const BAR = 48;
const EDGE = 8;
const SMALLEST = 340;
const RIGHTS = "allow-scripts allow-same-origin allow-popups allow-forms allow-presentation";

export class OutsideLayer {
  constructor(screen) {
    this.screen = screen;
    this.node = null;
    this.id = "";
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && this.node && !document.querySelector(".layer")) {
        event.stopPropagation();
        this.hide();
      }
    }, { capture: true, signal: screen.stop.signal });
  }

  show(object, content, { height, link = null }) {
    this.hide();
    this.id = object.id;
    this.height = height;
    this.node = element("section", { class: "outside", "aria-label": shortText(object) },
      element("header", {}, element("span", { class: "grow" }, shortText(object)), link, iconButton("close", "Закрыть", () => this.hide())),
        content);
    this.screen.page.append(this.node);
    this.place();
  }

  hide() {
    this.node?.remove();
    this.node = null;
    this.id = "";
    if (this.address) {
      URL.revokeObjectURL(this.address);
      this.address = "";
    }
  }

  openEmbed(object) {
    const site = embedOf(object.url);
    if (!site) {
      return false;
    }
    const frame = element("iframe", { src: site.frame, title: shortText(object), sandbox: RIGHTS, allowfullscreen: true,
      allow: "autoplay; fullscreen; encrypted-media; picture-in-picture", referrerpolicy: "strict-origin-when-cross-origin" });
    const link = element("a", { class: "tool", href: object.url, target: "_blank", rel: "noopener noreferrer",
      title: `Открыть на сайте: ${site.name}`,
      "aria-label": `Открыть на сайте: ${site.name}` }, icon("arrow_line"));
    this.show(object, frame, { link });
    return true;
  }

  async openSound(object) {
    try {
      const blob = await readPicture(object.file);
      const address = URL.createObjectURL(blob);
      const isVideo = blob.type.startsWith("video/");
      const player = element(isVideo ? "video" : "audio", { src: address, controls: true, autoplay: true, playsinline: true });
      this.show(object, player, { height: isVideo ? null : BAR * 2 + EDGE });
      this.address = address;
    } catch (error) {
      toast(`Не открылось: ${error.message}`, { isBad: true });
    }
  }

  // Stands exactly over the card and goes with the canvas; on a phone, or over a small card, it takes the size a player needs.
  place() {
    if (!this.node) {
      return;
    }
    const object = this.screen.store.objects.get(this.id);
    if (!object) {
      this.hide();
      return;
    }
    const { view } = this.screen;
    const [left, top] = view.toScreen(object.x, object.y);
    const width = Math.min(view.width - EDGE * 2, Math.max(SMALLEST, object.width * view.camera.zoom));
    const height = this.height || Math.min(view.height - EDGE * 2, Math.max(width * 9 / 16 + BAR, object.height * view.camera.zoom + BAR));
    const isPhone = view.width < 700;
    const x = isPhone ? EDGE : left;
    const y = isPhone ? Math.max(EDGE, (view.height - height) / 3) : top - BAR;
    Object.assign(this.node.style, { width: `${Math.round(width)}px`, height: `${Math.round(height)}px`,
      transform: `translate(${Math.round(x)}px, `
      + `${Math.round(y)}px)` });
  }
}
