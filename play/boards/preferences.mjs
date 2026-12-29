// Settings of the person in this browser, the same for all boards: theme, motion, keys, sounds, this screen. A leaf: anything may import
// it.
//   preferences.get("motion")   preferences.set("motion", "less")   preferences.addEventListener("change", ({ detail: name }) => ...)
// The theme is written on <html data-theme> already in index.html, before the first paint; css knows only that attribute.
const KEY = "boards.settings";
const USUAL = {
  theme: "system", motion: "system", playsGifs: true, isPrecise: false, hasSingleKeys: true, hasSounds: false, speaks: false,
  marksColors: false, showsCursors: true, checksSpelling: true, fingersMove: null, viewsFirst: true, isBig: false, hasTabs: null, offersTemplates: true, pointing: "auto", skinTone: 0,
};

const darkness = matchMedia("(prefers-color-scheme: dark)");
const stillness = matchMedia("(prefers-reduced-motion: reduce)");

class Preferences extends EventTarget {
  read() {
    try {
      return JSON.parse(localStorage.getItem(KEY) || "{}") || {};
    } catch {
      return {};
    }
  }

  get(name) {
    if (!Object.hasOwn(USUAL, name)) {
      throw new Error(`no setting "${name}"`);
    }
    return this.read()[name] ?? USUAL[name];
  }

  set(name, value) {
    if (!Object.hasOwn(USUAL, name)) {
      throw new Error(`no setting "${name}"`);
    }
    localStorage.setItem(KEY, JSON.stringify({ ...this.read(), [name]: value }));
    this.tell(name);
  }

  tell(name) {
    this.apply();
    this.dispatchEvent(new CustomEvent("change", { detail: name }));
  }

  // The owner of a board may choose one theme for everybody on it; it lasts while the board is open.
  force(theme) {
    if ((this.forced || "") !== (theme || "")) {
      this.forced = theme || "";
      this.tell("theme");
    }
  }

  get isDark() {
    const theme = this.forced || this.get("theme");
    return theme === "dark" || (theme === "system" && darkness.matches);
  }

  get isStill() {
    const motion = this.get("motion");
    return motion === "less" || (motion === "system" && stillness.matches);
  }

  // What the whole document must know: css reads the attributes, the browser reads the spelling.
  apply() {
    const root = document.documentElement;
    root.dataset.theme = this.isDark ? "dark" : "light";
    root.dataset.motion = this.isStill ? "less" : "full";
    document.querySelector("meta[name=theme-color]")?.setAttribute("content", this.isDark ? "#1c1e22" : "#ffffff");
    document.body.spellcheck = this.get("checksSpelling");
  }
}

export const preferences = new Preferences();
preferences.apply();
darkness.addEventListener("change", () => preferences.tell("theme"));
stillness.addEventListener("change", () => preferences.tell("motion"));
// The same person with a second tab: the change is seen there too.
addEventListener("storage", event => event.key === KEY && preferences.tell("all"));

// The same shape as matchMedia, so the canvas asks `reducedMotion.matches` as it always did.
export const reducedMotion = {
  get matches() {
    return preferences.isStill;
  },
};
