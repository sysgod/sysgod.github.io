// Search in the open page: Ctrl+F, all places are marked, Enter goes to the next one.
import { iconButton, make } from "./dom.js";

const HIGHLIGHTS = ["wiki-find", "wiki-find-now"];
let bar = null;

// The word without accents, "ё" as "е", in small letters. places[index]: where the letter with this number stands in the text itself.
const SAME = { ё: "е", "\u00a0": " " };
export function plainLetters(words) {
  let text = "";
  const places = [];
  for (let at = 0; at < words.length; at++) {
    const letter = words[at].toLowerCase();
    // "й" and "ї" are letters of their own, not a letter with an accent.
    const simple = SAME[letter] ?? (/[а-яієґї]/.test(letter) ? letter : letter.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
    for (const own of simple) {
      text += own;
      places.push(at);
    }
  }
  return { text, places: [...places, words.length] };
}

export function closeFind() {
  bar?.remove();
  bar = null;
  HIGHLIGHTS.forEach(name => globalThis.CSS?.highlights?.delete(name));
}

export function findInPage(editor) {
  closeFind();
  const field = make("input", { type: "search", "aria-label": "Найти на странице", placeholder: "Найти на странице" });
  const count = make("span", { class: "soft", "aria-live": "polite" });
  let places = [];
  let now = 0;

  function collect(words) {
    const found = [];
    const walker = document.createTreeWalker(editor.root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node && words; node = walker.nextNode()) {
      const { text, places: letters } = plainLetters(node.data);
      for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + words.length)) {
        const range = document.createRange();
        range.setStart(node, letters[at]);
        range.setEnd(node, letters[at + words.length]);
        found.push(range);
      }
    }
    return found;
  }

  function show() {
    count.textContent = field.value ? (places.length ? `${now + 1} из ${places.length}` : "нет") : "";
    if (globalThis.CSS?.highlights) {
      CSS.highlights.set("wiki-find", new Highlight(...places));
      CSS.highlights.set("wiki-find-now", new Highlight(...places.slice(now, now + 1)));
    }
    if (places[now]) {
      openFolds(places[now].startContainer);
      places[now].startContainer.parentElement.scrollIntoView({ block: "center" });
    }
  }

  // A found word inside a folded block: the block opens.
  function openFolds(node) {
    const place = editor.rowOf(node.parentElement);
    if (place && node.parentElement.closest("[hidden]")) {
      editor.reveal(place);   // a tab that is not chosen
    }
    for (let element = node.parentElement.closest(".is-folded"); element; element = element.parentElement.closest(".is-folded")) {
      const row = editor.rowOf(element);
      if (row.words?.contains(node)) {
        return;
      }
      editor.view.toggle(row);
    }
  }

  const step = direction => {
    now = places.length ? (now + direction + places.length) % places.length : 0;
    show();
  };
  field.addEventListener("input", () => {
    places = collect(plainLetters(field.value.trim()).text);
    now = 0;
    show();
  });
  field.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      closeFind();
    }
  });
  bar = make("div", { class: "find-bar", role: "search" }, field, count, iconButton("up", "Прошлое место", () => step(-1)),
    iconButton("down", "Следующее место", () => step(1)),
    iconButton("close", "Закрыть", closeFind));
  document.body.append(bar);
  field.focus();
}
