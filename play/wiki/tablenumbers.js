// A number of a table as the page shows it: words, a bar, a ring. The form of the words: numbers.js.
import { make } from "./dom.js";
import { numberText, readNumberForm } from "./numbers.js";

export function showNumber(value, form) {
  const { look, most, colour, isBare } = readNumberForm(form);
  const words = numberText(value, form);
  const text = make("span", { text: words });
  if (!look) {
    return [text];
  }
  const share = Math.max(0, Math.min(1, value / most));
  const mark = make("i", { class: `number-${look} ${colour ? `mark-${colour}` : ""}`, title: words, role: "img", "aria-label": words },
    look === "bar" ? make("b", {}) : null);
  mark.style.setProperty("--share", `${share * 100}%`);
  return isBare ? [mark] : [text, mark];
}
