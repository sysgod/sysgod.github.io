// The sparing mode: for a machine without help from the graphics card. One point of the canvas for one point of the screen, no shadows, no
// movement for beauty. It turns on by itself when the browser draws by the processor; the person may decide otherwise. A leaf.
const KEY = "boards.sparing";
const SOFTWARE = /swiftshader|llvmpipe|software|basic render|softpipe/i;
let graphics = null;

// Asked once for the life of the page: a context of the graphics card is not free.
export function graphicsOf() {
  if (graphics) {
    return graphics;
  }
  const context = document.createElement("canvas").getContext("webgl");
  const about = context?.getExtension("WEBGL_debug_renderer_info");
  const name = context ? String(context.getParameter(about ? about.UNMASKED_RENDERER_WEBGL : context.RENDERER)) : "";
  context?.getExtension("WEBGL_lose_context")?.loseContext();
  graphics = { name, isSoftware: !context || SOFTWARE.test(name) };
  return graphics;
}

class Sparing extends EventTarget {
  // "" = by itself, "on", "off"
  get chosen() {
    try {
      return localStorage.getItem(KEY) || "";
    } catch {
      return "";
    }
  }

  get isOn() {
    this.known ??= this.chosen ? this.chosen === "on" : graphicsOf().isSoftware;
    return this.known;
  }

  choose(value) {
    localStorage.setItem(KEY, value);
    this.known = null;
    this.show();
    this.dispatchEvent(new Event("change"));
  }

  show() {
    document.documentElement.classList.toggle("is-sparing", this.isOn);
  }
}

export const sparing = new Sparing();
