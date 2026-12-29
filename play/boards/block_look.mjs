// Block "look": accessibility and look of the board (spec BD-03): settings, keys, spoken names, the check, moving pictures.
import { PALETTE } from "./shared/objects.mjs";
import { BAR_KEYS, watchBars } from "./access_bars.mjs";
import { BoardWalker, WALK_KEYS } from "./access_keys.mjs";
import { SpokenMirror } from "./access_mirror.mjs";
import { boardAsList, checkPanel } from "./access_panel.mjs";
import { openAltForm } from "./alt_text.mjs";
import { element, iconButton } from "./dom.mjs";
import { choiceRow, openSettings, section, switchRow } from "./settings_window.mjs";
import { soundOfOthers } from "./sounds.mjs";
import { hush, prepareSpeech } from "./speech.mjs";

const NEEDS_WORDS = ["picture", "media", "embed", "table", "kanban", "timeline", "chart", "mindmap", "lanes", "frame", "pen", "sticker",
  "link", "grid", "dates", "people"];

const openAccess = screen => openSettings({ screen, only: "access", title: "Доступность" });

const lookRows = refresh => [
  choiceRow("theme", "Тема", [["system", "Системная"], ["light", "Светлая"], ["dark", "Тёмная"]], refresh),
];

const accessRows = ({ screen, refresh, close }) => [
  choiceRow("motion", "Движение", [["system", "Системное"], ["less", "Меньше"], ["full", "Обычное"]], refresh),
  switchRow("playsGifs", "Живые GIF", "при «меньше движения» стоят на месте"),
  switchRow("isPrecise", "Точный выбор", "рамкой выбирается то, что накрыто на 90 %"),
  switchRow("hasSingleKeys", "Клавиши из одной буквы", "выключите, если их нажимает программа чтения или голос"),
  switchRow("marksColors", "Знаки на цветах", `у каждого из ${Object.keys(PALETTE).length} цветов стикера свой значок`),
  switchRow("showsCursors", "Чужие курсоры"),
  switchRow("hasSounds", "Звуки, когда другие добавляют и убирают"),
  switchRow("speaks", "Читать вслух голосом браузера", "Alt + I, Alt + R, Alt + S", { run: isOn => isOn || hush() }),
  screen ? element("div", { class: "actions" },
    ...[["access", "Проверить доску"], ["aslist", "Доска списком"]].map(([kind, label]) =>
      element("button", { type: "button", class: "ghost",
      "data-action": `open-${kind}`, onclick: () => {
        close();
        screen.side.open(kind);
      } }, label)),
    element("button", { type: "button", class: "ghost", "data-action": "open-keys", onclick: () => {
      close();
      screen.openHelp();
    } }, "Клавиши")) : null,
];

export const lookBlock = {
  name: "look",
  icons: {
    access: "M12 3.500a1.500 1.500 0 1 1 0 3a1.500 1.500 0 1 1 0-3zM5 9l7 1.500L19 9M12 10.500V15M12 15l-3 6M12 15l3 6",
    profile: "M12 4a4 4 0 1 1 0 8a4 4 0 1 1 0-8zM4.500 20.500c.8-4 3.800-6 7.500-6s6.700 2 7.500 6",
    words: "M4 5h16v11H9l-5 4zM8 9h8M8 12h4",
  },
  keys: [...WALK_KEYS, ...BAR_KEYS],
  panels: {
    access: { title: "Проверка доски", build: checkPanel, follows: true },
    aslist: { title: "Доска списком", build: boardAsList, follows: true },
  },
  settings: ({ screen, refresh, close }) => [section("look", "Вид", lookRows(refresh)),
    section("access", "Доступность", accessRows({ screen, refresh, close }))],
  listTop: () => [iconButton("profile", "Профиль и настройки", () => openSettings(), { "data-action": "profile" })],
  boardMenu: screen => [
    { name: "access-menu", icon: "access", label: "Доступность", run: () => openAccess(screen) },
    { name: "profile", icon: "profile", label: "Профиль и настройки", run: () => openSettings({ screen }) },
  ],
  objectMenu(screen, chosen) {
    const [object] = chosen;
    if (chosen.length !== 1) {
      return [];
    }
    return [
      NEEDS_WORDS.includes(object.type) && !object.locked ? { name: "alt", icon: "words", label: object.alt ? "Изменить описание"
        : "Описать словами",
        run: () => openAltForm(screen, object) } : null,
    ];
  },
  properties(bar, chosen) {
    const { view } = bar.screen;
    const [object] = chosen;
    if (chosen.length !== 1 || !view.isMovie(object.file)) {
      return [];
    }
    const isPlaying = view.isPlaying(object.file);
    return [bar.button(isPlaying ? "pause" : "play", isPlaying ? "Остановить GIF" : "Пустить GIF", () => {
      view.playMovie(object.file, !isPlaying);
      bar.update();
    }, { "data-action": "gif" })];
  },
  start(screen) {
    prepareSpeech();
    const { signal } = screen.stop;
    screen.walker = new BoardWalker(screen);
    // The button "stop" appears when the picture turns out to be a moving one.
    screen.view.onMovie = () => screen.properties.update();
    const mirror = new SpokenMirror(screen);
    watchBars(screen, signal);
    screen.store.addEventListener("others", ({ detail }) => soundOfOthers(detail), { signal });
    return [{
      place: () => mirror.place(),
      selected: () => {
        screen.walker.selected();
        mirror.showChosen();
      },
      close: () => {
        mirror.close();
        hush();
      },
    }];
  },
};

