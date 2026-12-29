// Words for people who listen: a region the screen reader follows, and, when asked for, the voice of the browser itself.
import { element } from "./dom.mjs";
import { preferences } from "./preferences.mjs";

const PAUSE_MS = 60;
const SHOWN_MS = 6000;
let region = null;
let box = null;
let speaking = 0;
let hiding = 0;

function regionOf() {
  if (!region?.isConnected) {
    region = element("div", { id: "spoken", class: "onlyspoken", role: "status", "aria-live": "polite", "aria-atomic": "true" });
    document.body.append(region);
  }
  return region;
}

// The region must be there before its first words, or the first ones are lost.
export const prepareSpeech = () => regionOf();

// isShown: the same words for the eyes, for people who walk the board with keys and do not listen.
export function announce(text, { isShown = false } = {}) {
  const node = regionOf();
  clearTimeout(speaking);
  // The same words twice are not news for a screen reader, so the region is emptied first.
  node.textContent = "";
  speaking = setTimeout(() => {
    node.textContent = text;
  }, PAUSE_MS);
  if (preferences.get("speaks") && window.speechSynthesis) {
    speechSynthesis.cancel();
    const words = new SpeechSynthesisUtterance(text);
    words.lang = "ru-RU";
    speechSynthesis.speak(words);
  }
  if (isShown) {
    box?.remove();
    box = element("div", { class: "aloud", "aria-hidden": "true" }, text);
    document.body.append(box);
    clearTimeout(hiding);
    hiding = setTimeout(() => box.remove(), SHOWN_MS);
  }
}

export function hush() {
  window.speechSynthesis?.cancel();
  box?.remove();
}
