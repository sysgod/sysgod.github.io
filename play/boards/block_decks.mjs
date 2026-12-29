// Block "decks": slides: a deck on the board, its rows, its own link, PowerPoint and PDF (spec BD-03)
import { followDecks, placeSlides, settleDeck, shownSlides } from "./shared/deck_slides.mjs";
import { askDeck, DECK_FILES, deckEntries, importDeck, isDeckFile, saveSlide } from "./deck_files.mjs";
import { deckFocus } from "./deck_focus.mjs";
import { addSlide, chooseLayout, copySlide, deckOf, framesToDeck, mayChange, removeSlide, showDeck,
  takeOut } from "./deck_hands.mjs";
import { pickFiles } from "./dom.mjs";
import { openFocus } from "./focus.mjs";

const RESETTLE_MS = 900;
const PLUS_AWAY = 26;

// Two people may put slides into one deck at the same moment; when both changes are here, the places are counted once more.
function keepDecks({ store }) {
  let timer = 0;
  const follow = (changes, objects) => {
    const more = followDecks(changes, objects);
    if (more.length) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const decks = [...store.objects.values()].filter(object => object.type === "deck" && !object.locked);
        const late = store.canEdit && !store.draft.size ? decks.flatMap(deck => settleDeck(deck, store.objects)) : [];
        if (late.length) {
          store.edit(late, { isUndoable: false, isStep: true });
        }
      }, RESETTLE_MS);
    }
    return more;
  };
  store.companions.push(follow);
  return { close: () => clearTimeout(timer) };
}

const deckHands = {
  starter: () => ({ set: {} }),
  cursor: () => "move",
  size: object => ({ width: object.width, height: object.height }),
  // «+» at the end of every row and under the last one.
  pluses(tools, deck) {
    const { zoom } = tools.view.camera;
    if (deck.width * zoom < 160 || !mayChange(tools.store, deck)) {
      return [];
    }
    const { rows } = placeSlides(deck, tools.store.objects);
    const plus = (x, y, label, after) => ({ x, y, ...(after === "row" || after === "end" ? { shiftY: PLUS_AWAY } : { shiftX: PLUS_AWAY }),
      label,
      run: () => {
        const [left, top] = tools.view.toScreen(x, y);
        const box = tools.view.canvas.getBoundingClientRect();
        chooseLayout({ x: box.left + left, y: box.top + top }, name => addSlide(tools.screen, deck, name, after));
      } });
    return [...rows.map(({ y, height, slides }, index) => plus(deck.x + deck.width, y + height / 2, rows.length > 1
      ? `Слайд в ряд ${index + 1}` : "Слайд", slides.at(-1).slide)),
    plus(deck.x + deck.width / 2, deck.y + deck.height, rows.length ? "Новый ряд слайдов" : "Слайд", rows.length ? "row" : "end")];
  },
  buttons: (bar, deck) => {
    const { screen } = bar;
    const adder = bar.button("slide-add", "Добавить слайд", () => chooseLayout(adder, name => addSlide(screen, deck, name)));
    return [adder, bar.button("play", "Показ", () => showDeck(screen, deck)),
      bar.button("fit", "Открыть во весь экран", () => openFocus(screen, deck.id))];
  },
};

function menuOf(screen, chosen) {
  const { store } = screen;
  const [first] = chosen;
  if (chosen.length === 1 && first.type === "deck") {
    return [{ name: "deckopen", icon: "deck", label: "Открыть во весь экран", run: () => openFocus(screen, first.id) },
      shownSlides(first, store.objects).length ? { name: "deckshow", icon: "play", label: "Показ", run: () => showDeck(screen, first) }
        : null,
      ...deckEntries(screen, first)].filter(Boolean);
  }
  if (!chosen.length || !chosen.every(object => object.type === "frame")) {
    return [];
  }
  const deck = chosen.length === 1 && deckOf(store, first);
  if (deck) {
    const mayEdit = mayChange(store, deck);
    return [{ name: "slide_png", icon: "export", label: "Скачать этот слайд картинкой", run: () => saveSlide(screen, first) },
      mayEdit ? { name: "slide_copy", icon: "copy", label: "Ещё один такой же слайд", run: () => copySlide(screen, first) } : null,
      mayEdit ? { name: "slide_out", icon: "frame", label: "Вынуть из колоды", run: () => takeOut(screen, first) } : null,
      mayEdit ? { name: "slide_remove", icon: "trash", label: "Убрать слайд", isBad: true, run: () => removeSlide(screen, first) } : null]
      .filter(Boolean);
  }
  const free = chosen.filter(frame => !frame.locked && !deckOf(store, frame));
  if (!store.canEdit || !free.length) {
    return [];
  }
  const decks = [...store.objects.values()].filter(object => object.type === "deck" && !object.locked).slice(0, 5);
  return [...decks.map(object => ({ name: `todeck_${object.id}`, icon: "deck", label: `В слайды «${object.text || "Слайды"}»`,
    run: () => framesToDeck(screen, free, object) })), { name: "todeck", icon: "deck", label: free.length === 1
      ? "Сделать слайдом новой колоды"
    : `Сделать слайдами: ${free.length}`, run: () => framesToDeck(screen, free) }];
}

export const decksBlock = {
  name: "decks",
  icons: {
    deck: "M4 8h16v11H4zM6 5h12M8 2.500h8M8 12h5M8 15h8",
    deckfile: "M4 5h16v11H4zM12 16v5M9 21h6M10 8v5l4-2.500z",
    "slide-add": "M4 6h16v12H4zM12 9v6M9 12h6",
  },
  widgets: { deck: deckHands },
  focus: { deck: { build: deckFocus } },
  insert: screen => [["Документы", [
    { name: "deckfile", label: "Слайды из PDF или PowerPoint", run: async () => {
      const [file] = await pickFiles(DECK_FILES);
      if (file) {
        importDeck(screen, file);
      }
    } }]]],
  objectMenu: menuOf,
  takeFile(screen, file, place) {
    if (!isDeckFile(file)) {
      return false;
    }
    askDeck(screen, file, place);
    return true;
  },
  start: screen => keepDecks(screen),
};
