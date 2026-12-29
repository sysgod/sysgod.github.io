// The real page, video or sound of an embed or a file, opened over its card on the canvas. Nothing of another site is asked for before
// somebody presses: the frame is made on the press, sandboxed, and only for the sites of shared/embeds.mjs.
import { frameOf } from "./shared/embeds.mjs";
import { shortText } from "./shared/objects.mjs";
import { readPicture } from "./api.mjs";
import { element, iconButton, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";

const BAR = 48;
const EDGE = 8;
const HOME_RIGHTS = "allow-scripts allow-same-origin allow-popups allow-forms allow-modals allow-downloads";
const SMALLEST = 340;
// Places where our own pages and prototypes live. A window from there with allow-same-origin would read the sign-in this browser keeps for
// us, so it gets an origin of nobody. The same rule: rightsFor in play/wiki/siteview.js.
const OWN_PLACES = /(^|\.)(github\.io|workers\.dev|pages\.dev|localhost)\.?$/i;

export function rightsFor(address, home = location.origin) {
  const { origin, hostname } = new URL(address, `${home}/`);
  const isOwn = origin === home || OWN_PLACES.test(hostname);
  return `allow-scripts allow-popups allow-forms allow-presentation${isOwn ? "" : " allow-same-origin"}`;
}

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

  // bar: how much room the content's own row of buttons takes besides the header.
  show(object, content, { height, link = null, bar = 0 }) {
    this.hide();
    this.more = bar;
    this.id = object.id;
    this.height = height;
    this.node = element("section", { class: "outside", "aria-label": shortText(object) },
      element("header", {}, element("span", { class: "grow" }, shortText(object)), link, height ? null
        : iconButton("fit", "Во весь экран", () => this.setWhole(!this.isWhole), { "data-action": "outside-whole",
          "aria-pressed": "false" }),
        iconButton("close", "Закрыть", () => this.hide(), { "data-action": "outside-close" })),
        content);
    this.screen.page.append(this.node);
    this.place();
  }

  setWhole(isWhole) {
    this.isWhole = !!this.node && isWhole;
    this.node?.classList.toggle("is-whole", this.isWhole);
    this.node?.querySelector("[data-action=outside-whole]")?.setAttribute("aria-pressed", String(this.isWhole));
    this.place();
  }

  hide() {
    this.isWhole = false;
    this.node?.remove();
    this.node = null;
    this.id = "";
    if (this.address) {
      URL.revokeObjectURL(this.address);
      this.address = "";
    }
  }

  openEmbed(object) {
    const site = frameOf(object.url);
    if (!site) {
      return false;
    }
    // Another board is our own page at an address made here, never the pasted one: it needs its sign-in, and the rights are of whoever
    // looks.
    const address = site.isHome ? `${location.origin}${location.pathname}#/${site.board}${site.object ? `/${site.object}` : ""}`
      : site.frame;
    const frame = element("iframe", { src: address, title: shortText(object), sandbox: site.isHome ? HOME_RIGHTS : rightsFor(address),
      allowfullscreen: true,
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
      this.show(object, element("audio", { src: address, controls: true, autoplay: true }), { height: BAR * 2 + EDGE });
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
    if (this.isWhole) {
      Object.assign(this.node.style, { width: "100%", height: "100%", transform: "none" });
      return;
    }
    const { view } = this.screen;
    const [left, top] = view.toScreen(object.x, object.y);
    const width = Math.min(view.width - EDGE * 2, Math.max(SMALLEST, object.width * view.camera.zoom));
    const bars = BAR + this.more;
    const wanted = Math.max(width * 9 / 16, object.height * view.camera.zoom) + bars;
    const height = this.height || Math.min(view.height - EDGE * 2, wanted);
    const isPhone = view.width < 700;
    const x = isPhone ? EDGE : left;
    const y = isPhone ? Math.max(EDGE, (view.height - height) / 3) : top - BAR;
    Object.assign(this.node.style, { width: `${Math.round(width)}px`, height: `${Math.round(height)}px`,
      transform: `translate(${Math.round(x)}px, `
      + `${Math.round(y)}px)` });
  }
}
