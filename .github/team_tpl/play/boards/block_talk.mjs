// Block "talk" on the page (spec BD-03 §19): comments, calls to people, the feed, stories told over a board, what changed without me.
import { call, isGuest } from "./api.mjs";
import { CatchUp } from "./catch_up.mjs";
import { element, iconButton, openMenu, toast } from "./dom.mjs";
import { bell, openFeed, watchFeed, wishesSection } from "./feed.mjs";
import { openEmbedDoor } from "./embed_door.mjs";
import { guarded } from "./page_parts.mjs";
import { callablePeople, noteCalled } from "./callable_people.mjs";
import { openRecordPage } from "./record_page.mjs";
import { BoardScreen } from "./screen.mjs";
import { boundsOf, touches } from "./shared/geometry.mjs";
import { shortText } from "./shared/objects.mjs";
import { stillNamed } from "./shared/talk_words.mjs";
import { recordChoices, storiesNow, storiesPanel } from "./story_panel.mjs";
import { TalkNodes } from "./talk_nodes.mjs";
import { newsPanel } from "./talk_panel.mjs";
import { TalkState } from "./talk_state.mjs";
import { addHints } from "./typing_hints.mjs";

const MOST_CARDS = 8;
const GREET_MS = 1800;
const HANDS_MS = 300;
const CAMERA = "M3 7h12v10H3zM15 10.5l6-3v9l-6-3";
const SCREENCAST = "M3 5h18v11H3zM8 20h8M12 16v4M10 8.5l5 2.5-5 2.5z";

// ---------------------------------------------------------------- «@» in the words of an object

function watchEditor(screen) {
  const { tools, store, talk } = screen;
  const onFocus = ({ target }) => {
    const { editing } = tools;
    if (!editing || editing.area !== target || target.dataset.hints || isGuest() || editing.spot) {
      return;
    }
    target.dataset.hints = "on";
    const { id } = editing;
    const chosen = new Map();
    addHints(target, { people: () => callablePeople(screen), onPerson: person => {
      noteCalled(person);
      chosen.set(person.id, person);
      talk.names.set(person.id, person.name);
    } });
    // After the words themselves are written: the news must carry them, and a name that was rubbed out calls nobody.
    target.addEventListener("blur", () => setTimeout(() => {
      const object = store.objects.get(id);
      const before = object?.mentions || [];
      const people = new Map([...talk.named(before).map(person => [person.id, person]), ...chosen]);
      const named = object ? stillNamed(object.text || "", [...people.values()]) : [];
      const isSame = before.length === named.length && before.every(person => named.includes(person));
      object && !isSame && store.edit([{ id, set: { mentions: named.length ? named : null } }], { isUndoable: false });
    }));
  };
  screen.page.addEventListener("focusin", onFocus, { signal: screen.stop.signal });
}

// ---------------------------------------------------------------- pins: new ones have a dot, a pinned talk stands open, a draft waits

function drawNew(context, screen) {
  const { view, talk } = screen;
  if (talk.isHidden) {
    return;
  }
  for (const thread of talk.threads()) {
    if (view.isPinShown(thread) && !thread.resolved && talk.isUnread(thread)) {
      // Overlays are painted in pixels of the screen, a pin has one size at any distance.
      const { x, y, width } = view.pinBounds(thread);
      const [left, top] = view.toScreen(x + width * 0.88, y + width * 0.14);
      context.beginPath();
      context.arc(left, top, 6.5, 0, Math.PI * 2);
      context.fillStyle = "#e03131";
      context.fill();
      context.lineWidth = 2;
      context.strokeStyle = view.theme.sheet;
      context.stroke();
    }
  }
}

class Cards {
  constructor(screen) {
    this.screen = screen;
    this.box = element("div", { class: "talkcards", onpointerdown: () => {
      this.isHeld = true;
    } });
    ["pointerup", "pointercancel"].forEach(name => addEventListener(name, () => {
      this.isHeld = false;
    }, { capture: true, signal: screen.stop.signal }));
    this.cards = new Map();
    screen.page.append(this.box);
    this.draft = element("button", { type: "button", class: "draftpin", title: "Недописанный комментарий",
      "aria-label": "Недописанный комментарий",
      hidden: true, onclick: () => screen.side.open("comments", { draft: screen.talk.draftOf("new").spot }) }, "…");
    this.box.append(this.draft);
    const { signal } = screen.stop;
    const later = () => {
      this.isOld = true;
      screen.view.invalidate();
    };
    screen.store.addEventListener("objects", later, { signal });
    screen.talk.addEventListener("change", later, { signal });
    screen.talk.addEventListener("draft", later, { signal });
    this.isOld = true;
  }

  close() {
    this.box.remove();
  }

  rebuild() {
    this.isOld = false;
    const { talk, store } = this.screen;
    const threads = talk.isHidden || store.shownVersion ? [] : talk.threads().filter(thread => thread.pinned && !thread.resolved
      && thread.part !== "record").slice(0, MOST_CARDS);
    const wanted = new Set(threads.map(thread => thread.id));
    for (const [id, node] of this.cards) {
      if (!wanted.has(id)) {
        node.remove();
        this.cards.delete(id);
      }
    }
    for (const thread of threads) {
      const node = element("div", { class: "talkcard" }, talk.nodes.thread(thread, { isCard: true }));
      this.cards.get(thread.id)?.remove();
      this.cards.set(thread.id, node);
      this.box.append(node);
    }
    this.waiting = store.canDiscuss && !talk.isHidden ? talk.draftOf("new")?.spot : null;
  }

  place() {
    const { view, talk, side } = this.screen;
    if (!talk) {
      return;
    }
    // Never under a pressed finger or an open menu: the press would be lost with its button.
    const { anchorElement } = document.querySelector(".menu") || {};
    const isTouched = this.isHeld || (anchorElement instanceof Element && this.box.contains(anchorElement));
    if (isTouched && this.isOld) {
      setTimeout(() => view.invalidate(), HANDS_MS);
    } else if (this.isOld && !this.box.contains(document.activeElement)) {
      this.rebuild();
    }
    this.cards.forEach((node, id) => {
      const thread = view.store.objects.get(id);
      const [left, top] = thread ? view.toScreen(thread.x, thread.y) : [-9999, 0];
      const isSeen = view.camera.zoom > 0.25 && left > -300 && left < view.width && top > -200 && top < view.height + 40;
      node.hidden = !isSeen;
      node.style.transform = `translate(${Math.round(left + 42)}px, ${Math.round(top - 36)}px)`;
    });
    this.draft.hidden = !this.waiting || !!side.draft;
    if (!this.draft.hidden) {
      const [left, top] = view.toScreen(this.waiting.x, this.waiting.y);
      this.draft.style.transform = `translate(${Math.round(left)}px, ${Math.round(top - 34)}px)`;
    }
  }
}

function attach(tools, start) {
  const { view, store } = tools;
  const { attached: thread } = tools.screenTalk;
  const click = point => {
    const object = view.objectAt(...point.world, { accepts: other => other.type !== "comment" });
    tools.setTool("select");
    if (!object) {
      toast("Здесь ничего нет: комментарий остался, где был");
      return;
    }
    const bounds = view.drawingOf(object).bounds;
    store.edit([{ id: thread, set: { target: object.id, x: Math.round(bounds.x + bounds.width - 18), y: Math.round(bounds.y + 12) } }]);
    toast("Комментарий прикреплён");
  };
  return start.kind === "mouse" ? { click, finish: click } : { ...tools.beginPan(start), click };
}

const hide = screen => {
  screen.talk.setHidden(!screen.talk.isHidden);
  toast(screen.talk.isHidden ? "Комментарии скрыты" : "Комментарии видны", { action: "Вернуть", onAction: () => hide(screen) });
};

async function openBoard(board, page) {
  const screen = new BoardScreen(page.root, board, { onLost: page.showProblem, onTitle: title => {
    document.title = `${title} · Доски`;
  } });
  await page.openScreen(screen);
  return screen;
}

function playHere(screen, story) {
  const object = screen?.store?.objects.get(story);
  if (object) {
    screen.talktrack.play(object);
  } else if (screen?.store?.board) {
    toast("Этого рассказа уже нет");
  }
}

// In the show: the stories that lie on the frame are told without leaving it.
function storyInShow(screen) {
  let here = [];
  let shown = null;
  const node = iconButton("mic", "Включить рассказ", () => {
    const play = story => {
      screen.talktrack.play(story);
      screen.page.addEventListener("storyend", () => screen.tools.isPresenting && shown
        && screen.view.flyTo(screen.view.cameraFor(boundsOf(shown),
        { margin: 16, bottom: 56, largest: 3, isBare: true })), { once: true });
    };
    here.length === 1 ? play(here[0]) : openMenu(node, here.map(story => ({ name: story.id, icon: "mic", label: shortText(story, 50),
      run: () => play(story) })));
  }, { "data-action": "show-story", hidden: true });
  return [{ node, frame: frame => {
    screen.talktrack.close();
    shown = frame;
    here = [...screen.store.objects.values()].filter(object => object.type === "media" && (object.track?.length || object.story)
      && (object.frame === frame.id || touches(boundsOf(object), boundsOf(frame))));
    node.hidden = !here.length;
  } }];
}

const openTalk = async ([, board, thread], page) => {
  const screen = await openBoard(board, page);
  const object = screen.store?.objects.get(thread);
  if (object) {
    screen.side.open("comments", { thread });
    screen.showObject(object);
  } else if (screen.store?.board) {
    toast("Этого обсуждения уже нет");
  }
};

export const talkBlock = {
  name: "talk",
  // A tile of «+» takes the icon of its own name.
  icons: { camera: CAMERA, story_camera: CAMERA, screencast: SCREENCAST, story_screen: SCREENCAST,
    scissors: "M6 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M6 20.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M8 7.5L20 18M8 16.5L20 6",
    news: "M4 5h16v11h-9l-5 4v-4H4zM12 8v3M12 13.4v.1", wishes: "M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4", bellOff:
    "M6 17V11a6 6 0 0 1 9-5M18 10v7l2 2H7M10 21h4M4 4l16 16",
      footsteps: "M5 19V8a3 3 0 0 1 3-3h8a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h10M16 14l3 3-3 3" },
  tools: { attach: { label: "Прикрепить комментарий", place: "none", isForReaders: true, words: "Нажмите на объект", begin: attach } },
  keys: [
    { code: "KeyC", shift: true, keys: "Shift + C", meaning: "скрыть и показать комментарии", run: hide },
  ],
  panels: { updates: { title: "Новости доски", build: newsPanel, follows: true }, stories: { title: "Рассказы", build: storiesPanel } },
  routes: [
    { pattern: /^#\/(b_[0-9a-f]{12})\/talk\/(o_[0-9a-f]{12})$/, open: openTalk },
    { pattern: /^#\/(b_[0-9a-f]{12})\/story\/(o_[0-9a-f]{12})$/, open: async ([, board, story], page) =>
      playHere(await openBoard(board, page),
      story) },
    { pattern: /^#\/embed\/([0-9a-f]{48})\/story\/(o_[0-9a-f]{12})$/, open: async ([, key, story], page) =>
      playHere(await openEmbedDoor(page,
      key), story) },
    { pattern: /^#\/record(?:\?(.*))?$/, open: ([, given], page) => openRecordPage(page, given || "") },
    { pattern: /^#\/feed$/, open: async (match, page) => {
      await page.toList();
      await openFeed();
    } },
  ],
  showParts: storyInShow,
  insert: screen => [["Вставить", recordChoices(screen).filter(choice => choice.name !== "mic")]],
  settings: ({ close }) => [wishesSection(close)],
  listTop: () => (isGuest() ? [] : [bell()]),
  top: () => (isGuest() ? [] : [bell({ isWideOnly: true })]),
  boardMenu(screen) {
    const { talk } = screen;
    return [
      isGuest() ? null : { name: "feed", icon: "bell", label: "Уведомления", run: guarded(() => openFeed()) },
      { name: "updates", icon: "news", label: "Новости доски", run: () => screen.side.open("updates") },
      isGuest() ? null : { name: "stories", icon: "mic", label: "Рассказы", run: () => screen.side.open("stories") },
      isGuest() ? null : { name: "catch-up", icon: "footsteps", label: "Что поменялось без меня",
        run: guarded(() => screen.catchUp.walk()) },
      { name: "hide-comments", icon: "hidden", label: talk?.isHidden ? "Показать комментарии" : "Скрыть комментарии", hint: "Shift C",
        run: () => hide(screen) },
      isGuest() ? null : { name: "mute", icon: talk?.known.muted ? "bell" : "bellOff", label: talk?.known.muted
        ? "Включить уведомления этой доски"
        : "Без уведомлений этой доски", run: guarded(async () => {
        await call("feed_set", { board: screen.boardId, muted: !talk.known.muted });
        talk.known.muted = !talk.known.muted;
        toast(talk.known.muted ? "Доска без звука" : "Уведомления доски включены");
      }) },
    ];
  },
  start(screen) {
    screen.talk = new TalkState(screen, screen.store.talk);
    screen.talk.nodes = new TalkNodes(screen.talk);
    screen.catchUp = new CatchUp(screen);
    screen.view.overlays.push(context => drawNew(context, screen));
    screen.talk.addEventListener("change", () => screen.side.kind === "comments" && screen.side.boardChanged());
    screen.tools.screenTalk = screen.talk;
    watchEditor(screen);
    const cards = new Cards(screen);
    // The list of the stories is asked for again only when a story itself has changed.
    let before = "";
    screen.store.addEventListener("objects", () => {
      const now = JSON.stringify(storiesNow(screen.store).map(({ id, text, storyNote, cuts }) => [id, text, storyNote, cuts]));
      if (now !== before && screen.side.kind === "stories") {
        screen.side.fill();
      }
      before = now;
    }, { signal: screen.stop.signal });
    const timer = setTimeout(() => screen.catchUp.greet(screen.store.talk?.visited), GREET_MS);
    return [cards, { close: () => {
      clearTimeout(timer);
      screen.catchUp.close();
    } }];
  },
  startPage() {
    watchFeed();
  },
};
