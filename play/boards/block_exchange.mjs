// Block "exchange" on the page (spec BD-03 §22): a board out and in with all its files, boards of other programs, things from their
// clipboard,
// frames with boards and pages, slides that turn by themselves, the shelf of files, a photo right onto the board.
import { isBoardClip } from "./shared/clips.mjs";
import { isGuest } from "./api.mjs";
import { backupAsBoard, backupOntoBoard, isBackup, openBringWindow, pageChoices, pasteClip, saveBackup } from "./board_files.mjs";
import { element, pickFiles } from "./dom.mjs";
import { openEmbedLogin } from "./embed_door.mjs";
import { rememberScreen } from "./embed_options.mjs";
import { embedEntries } from "./embed_things.mjs";
import { openShelfWindow, putOnShelf } from "./shelf_window.mjs";

const SECONDS = [["", "Листать самой: нет"], ["3", "раз в 3 с"], ["5", "раз в 5 с"], ["10", "раз в 10 с"], ["15", "раз в 15 с"],
  ["30", "раз в 30 с"]];
const isJam = file => /\.jam$/i.test(file.name);

// Slides that turn by themselves: after the last one the first comes again. Any step by hand starts the count anew.
function turner(screen) {
  let timer = 0;
  let last = null;
  const start = `${screen.turnEvery || ""}`;
  const options = SECONDS.some(([value]) => value === start) ? SECONDS : [...SECONDS, [start, `раз в ${start} с`]];
  const node = element("select", { class: "turnevery", "data-action": "turn-every", "aria-label": "Листать слайды самой", onchange: () =>
    wait() },
    options.map(([value, label]) => element("option", { value, selected: value === start }, label)));
  screen.turnEvery = 0;
  const wait = () => {
    clearTimeout(timer);
    if (Number(node.value) && last) {
      timer = setTimeout(() => {
        const { go, index, count } = last;
        node.isConnected && count > 1 && go(index === count - 1 ? -count : 1);
      }, Number(node.value) * 1000);
    }
  };
  return { node, frame: (_, step) => {
    last = step;
    wait();
  } };
}

export const exchangeBlock = {
  name: "exchange",
  icons: {
    photo_now: "M4 8h3l2-3h6l2 3h3v11H4zM12 10.500a3.200 3.200 0 1 1 0 6.400a3.200 3.200 0 1 1 0-6.400z",
    shelf: "M4 4v16M20 4v16M4 11h16M4 19h16M7 11V6h3v5M12 11V7h4v4M8 19v-5h5v5",
    bring: "M4 5h7v6H4zM13 5h7v6h-7zM12 13v8M8.500 17.500L12 21l3.500-3.500",
  },
  routes: [{ pattern: /^#\/embed-login\/[0-9a-f]{48}$/, open: (_, page) => openEmbedLogin(page) }],
  insert: screen => [["Вставить", [
    { name: "photo_now", label: "Снять фото", run: async () =>
      screen.addPictures((await pickFiles("image/*", false, { capture: "environment" }))
      .map(file => ({ file }))) },
    isGuest() ? null : { name: "shelf", label: "Сохранённые файлы", run: () => openShelfWindow(screen) },
    { name: "bring", label: "Из других программ", run: () => openBringWindow(screen) },
  ].filter(Boolean)]],
  boardMenu: screen => [screen.store.canEdit ? { name: "bring", icon: "bring", label: "Загрузить доски из других программ",
    run: () => openBringWindow(screen) } : null],
  objectMenu: (screen, chosen) => [...embedEntries(screen, chosen), chosen.length === 1 && chosen[0].file && !isGuest()
    && ["picture", "media"].includes(chosen[0].type) ? { name: "to-shelf", icon: "shelf", label: "На полку", run: () => putOnShelf(screen,
      chosen[0]) }
    : null],
  exports: (screen, chosen) => (chosen.length ? [] : [{ name: "backup", title: "Копия со всеми файлами",
    about: "доска, комментарии, картинки и звук в одном архиве, загружается обратно", make: () => saveBackup(screen) }]),
  takeFile(screen, file, place) {
    if (isBackup(file)) {
      backupOntoBoard(screen, file);
      return true;
    }
    if (isJam(file)) {
      openBringWindow(screen, { files: [file], place });
      return true;
    }
    return false;
  },
  takeBoardFile(list, file) {
    if (!isBackup(file)) {
      return false;
    }
    backupAsBoard(list, file);
    return true;
  },
  takePaste(tools, data) {
    const [html, text] = [data.getData("text/html"), data.getData("text/plain")];
    if (!isBoardClip(html, text)) {
      return false;
    }
    pasteClip(tools.screen, { html, text });
    return true;
  },
  deckChoices: (screen, file, place) => pageChoices(screen, file, place),
  showParts: screen => [turner(screen)],
  start(screen) {
    rememberScreen(screen);
    return { close: () => rememberScreen(null) };
  },
};
