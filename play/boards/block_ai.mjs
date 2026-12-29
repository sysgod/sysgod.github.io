// Block "ai" on the page: the assistant of the studio on the boards (SK-02). The panel at the side is common (assistant_panel.mjs); what is
// said and done right on the board lies in helper_*.mjs. Server: Tools/Boards/core/block_ai.mjs, ai_boards.mjs.
import { isGuest } from "./api.mjs";
import { element, field, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { addAct } from "./action_hands.mjs";
import { Chains } from "./helper_chains.mjs";
import { HelperCursor } from "./helper_cursor.mjs";
import { HelperLine } from "./helper_line.mjs";
import { languageMenu, make, offerEdits, translate } from "./helper_make.mjs";
import { docParts } from "./helper_doc.mjs";
import { helperButton, helperTiles } from "./helper_menu.mjs";
import { helperOpener, helperPanel, listen, openAddress, openHelper, setPerson, setPlace, setScreen,
  toggleHelper } from "./helper_panel.mjs";
import { filmParts, storyParts, voiceParts } from "./helper_sounds.mjs";
import { threadParts } from "./helper_talks.mjs";
import { catchButton, openHow, openMade, openWishes, paintMade, weekButton } from "./helper_windows.mjs";
import { mayAsk, mayMake, oops } from "./helper_work.mjs";
import { MAKES } from "./shared/helper_words.mjs";
import { BoardList } from "./list.mjs";
import { MURKA_FACE } from "./murka.mjs";
import { button } from "./page_parts.mjs";

const isStep = chosen => chosen.length === 1 && chosen[0].type === "aistep";
const isMate = object => object?.type === "mate";
const things = screen => [...screen.store.objects.values()].filter(object => object.type !== "comment" && object.type !== "reply"
  && !object.isNotes);

// A button on the board that asks the assistant: what it makes and the wish lie in the button itself.
addAct("helper", async (screen, { actWish, actMakes = "notes" }) => {
  if (!mayMake(screen)) {
    toast("Эту кнопку нажимает тот, кто меняет доску и кому открыта Мурка");
  } else if (actWish) {
    await make(screen, actMakes, actWish, { chosen: screen.tools.selected.filter(object => object.type !== "action") }).catch(oops);
  } else {
    screen.helperLine.open({ format: actMakes });
  }
}, (screen, object, { choice }) => () => {
  const wish = element("textarea", { rows: 3, maxlength: 2000, "data-act": "actWish",
    placeholder: "Например: десять идей по теме выбранной рамки" });
  wish.value = object.actWish || "";
  return [choice("actMakes", "Что сделает Мурка", Object.entries(MAKES), object.actMakes || "notes"),
    { node: field("Что попросить. Пусто: спросит у того, кто нажал", wish), read: () => ({ actWish: wish.value.trim() || null }) }];
});

export const aiBlock = {
  name: "ai",
  icons: { helper: MURKA_FACE, aiphone: "M7 3h10v18H7zM10 6h4M11 18h2", aivote: "M4 6h10M4 12h14M4 18h7",
    board_whole: "M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z",
    aigear: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5", chain: "M3 5h7v5H3zM14 14h7v5h-7zM10 7.500h4v9",
      mate: "M4 3l5 12 2-5 5-2zM13 14h8v6h-8z",
    drawn: "M4 5h16v14H4zM4 16l5-5 5 5M17 7l.700 2.300L20 10l-2.300.700L17 13l-.700-2.300L14 10l2.300-.700z",
      photo_scheme: "M4 7h4l1.500-2h5L16 7h4v12H4zM8 11h3v3H8zM14 13h3M11 12.500h3",
    photo_screens: "M4 7h4l1.500-2h5L16 7h4v12H4zM10 9.500h4v7h-4z" },
  keys: [
    { code: "KeyA", alt: true, keys: "Alt + A", meaning: "попросить Мурку о выбранном или о новом", isOn: screen => mayMake(screen),
    run: screen => screen.helperLine.open() },
    { code: "KeyA", ctrl: true, shift: true, keys: "Ctrl + Shift + A", meaning: "Мурка сбоку", isOn: screen => mayAsk(screen.store),
      run: () => toggleHelper() },
  ],
  routes: [{ pattern: /^#\/assistant(?:\/(.*))?$/, open: async ([, words = ""], page) => {
    await page.openScreen(new BoardList(page.root, { onLost: page.showProblem }));
    await openAddress(words);
  } }],
  insert: (screen, anchor) => (mayMake(screen) ? [helperTiles(screen, anchor)] : []),
  top: screen => (mayAsk(screen.store) ? [helperOpener()] : []),
  listTop: list => {
    setScreen(null);
    setPlace(null);
    list.me && setPerson(list.me);
    return isGuest() ? [] : [helperOpener()];
  },
  properties: (bar, chosen) => {
    const { screen } = bar;
    if (!mayMake(screen)) {
      return [];
    }
    return [...(isStep(chosen) ? screen.chains.buttons(bar, chosen[0]) : []), chosen.some(object => object.type !== "comment")
      ? helperButton(bar, chosen) : null];
  },
  objectMenu: (screen, chosen) => (chosen.length === 1 && isMate(chosen[0]) ? [{ name: "mate_talk", icon: "mate", label: "Поговорить",
    run: () => screen.openHelper({ screen: "talk", mate: chosen[0].mateId }) }] : []),
  pressThing: (screen, object) => {
    if (isMate(object) && mayAsk(screen.store)) {
      screen.openHelper({ screen: "talk", mate: object.mateId });
      return true;
    }
    return false;
  },
  boardMenu: screen => {
    const isAsking = mayAsk(screen.store);
    const menu = () => screen.top.querySelector("[data-action=menu]");
    const hasChains = things(screen).some(object => object.type === "aistep");
    return [
      isAsking ? { name: "ai_wishes", icon: "helper", label: "Готовые просьбы Мурке",
      run: () => openWishes(screen).catch(oops) } : null,
      isAsking ? { name: "ai_how", icon: "help", label: "Как это сделать",
        run: () => openHow({ screen, person: screen.store.me.person }) } : null,
      { name: "ai_made", icon: "history", label: "Что здесь сделала Мурка", run: () => openMade(screen) },
      { name: "ai_signs", icon: "eye", label: screen.showsMade ? "Не отмечать сделанное Муркой" : "Отметить сделанное Муркой",
          run: () => {
        screen.showsMade = !screen.showsMade;
        screen.view.invalidate();
      } },
      hasChains ? { name: "ai_lines", icon: "chain", label: screen.chains.hidesLines
        ? "Показать линии цепочек" : "Скрыть линии цепочек у меня",
        run: () => screen.chains.turnLines(!screen.chains.hidesLines) } : null,
      mayMake(screen) ? { name: "ai_translate_all", icon: "text", label: "Перевести всю доску…", run: () => languageMenu(menu(), language =>
        translate(screen, language, things(screen)).catch(oops)) } : null,
      mayMake(screen) ? { name: "ai_offer_all", icon: "comment", label: "Мурка, предложи правки",
        run: () => offerEdits(screen).catch(oops) } : null,
    ];
  },
  emptyBoard: screen => (mayMake(screen)
    ? [element("div", { class: "actions" }, element("button", { type: "button", class: "ghost", "data-action": "board-by-words",
    onclick: () => screen.helperLine.open({ format: "board" }) }, icon("helper", 18), "Собрать доску по описанию"))] : []),
  helpEntries: ({ screen, close }) => (isGuest() ? [] : [button("Спросить, как это сделать", "help-how", () => {
    close();
    helperPanel().then(({ person }) => openHow({ screen, person })).catch(oops);
  })]),
  // Places other blocks keep for this one (blocks.mjs).
  threadParts, messageParts: voiceParts, storyParts, filmParts, docParts,
  catchParts: (screen, days) => (mayAsk(screen.store) ? [catchButton(screen, days)] : []),
  spaceParts: ({ space }) => {
    setScreen(null);
    setPlace({ kind: "space", id: space.id, title: space.title });
    return isGuest() ? [] : [weekButton({ space, who: async () => (await helperPanel()).person })];
  },
  shelfParts: close => (isGuest() ? [] : [button("Помощники студии", "shelf-mates", () => {
    close?.();
    openHelper({ screen: "mates" });
  })]),
  startPage: () => {
    // Loaded a little later than the page itself: nobody waits for the assistant to see a board.
    isGuest() || setTimeout(() => document.hidden || listen(), 4000);
    addEventListener("keydown", event => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === "KeyA" && !document.querySelector(".layer, .boardpage")
          && !isGuest()) {
        event.preventDefault();
        toggleHelper();
      }
    });
  },
  start(screen) {
    setScreen(screen);
    setPerson(screen.store.me.person);
    Object.assign(screen, { openHelper, helperPanel, chains: null, helperLine: null });
    screen.chains = new Chains(screen);
    const line = new HelperLine(screen);
    screen.helperLine = line;
    const cursor = new HelperCursor(screen.meeting);
    screen.meeting.use(cursor);
    screen.view.overlays.push(context => paintMade(screen, context));
    return [{ selected: () => line.selected(), close: () => {
      setScreen(null);
      screen.helperOffer?.();
    } }, { place: () => mayMake(screen) !== !line.node.hidden && line.show() }];
  },
};
