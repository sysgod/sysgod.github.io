// The assistant of the studio at the side of a page (SK-02): one panel for the tracker, the boards and the documents. The server is
// Tools/ServiceKit/ai.
// Shared file: change it in Tools/ServiceKit/page, then page_files.mjs copy.
//   const panel = createAssistantPanel({
//     call(operation, given) -> Promise, openRoom, api, token, person,          as every page of the services has them
//     place() -> { kind, id, title, picked, picked_title: short words of the chip } | null                              what is open now and what is selected there
//     pick(query) -> [{ kind, id, title }]                                       things to attach (optional)
//     openLink(link)                                                             a place of this service: "#B-12", "?page=..."
//     back: { operation: async (given, call) => answer => [{ operation, arguments }] }       how to undo: asked before, given the answer
//     after
//     insert(text) -> true when the page has a place for it (optional)           people() -> [{ id, name }]
//     describe(proposal) -> words, labels: { path: "страница" }                 (optional) how an offered change is named here
//     papers: { "Word": (title, markdown) => … }, keepSound(id), takePicture(file), windowLink()     (optional) more ways out of an answer
//     scopes(place) -> [["folder:…", "в этой папке"]], keepAnswer(title, text, sources), groups() -> [{ id, name }]   (optional)
//     readFile(file) -> { text } or { pictures: [blob] } or null                (optional) a better reader than ai_filewords.mjs
//     sayValue(value) -> words of an object or a list inside of an offered change (optional, otherwise JSON)
//     isWorkPlace(key) -> whether a helper may be kept inside of this place (optional, otherwise every place)
//     placeTitle(key) -> words, extraMenu() -> [[label, action]]     (optional)
//     isBusy(), onOpen(isOpen) (optional)                                        language: "ru"
//   });
//   panel.open({ screen, question, place, mate, skill, sound, run })    panel.close()    panel.toggle()    panel.news(message): a message
//   of the room person:<me>
import { el, faceOf, menu, press, tool } from "./ai_kit.mjs";
import { talkScreen } from "./ai_talk.mjs";
import { memoryScreen, sharedScreen, skillsScreen, talksScreen } from "./ai_lists.mjs";
import { mateScreen, matesScreen, runScreen, runsScreen, timersScreen } from "./ai_mates.mjs";
import { askConsent, meetingScreen, soundScreen } from "./ai_meeting.mjs";
import { logScreen, ownerScreen, serversScreen, usageScreen } from "./ai_owner.mjs";

const SCREENS = { talk: talkScreen, talks: talksScreen, shared: sharedScreen, memory: memoryScreen, skills: skillsScreen,
  mates: matesScreen, mate: mateScreen, runs: runsScreen, run: runScreen,
  timers: timersScreen, meetings: meetingScreen, sound: soundScreen, usage: usageScreen, owner: ownerScreen, log: logScreen,
    servers: serversScreen };
const POLL_MS = 4000;
const LONGEST_MS = 45 * 60000;
const SEEN = "ai.panel";

export function createAssistantPanel(options) {
  const { call, person } = options;
  const waiting = new Map();
  const listeners = new Set();
  let room = null;
  let state = null;
  let current = null;
  let trail = [];
  let isOpen = false;
  let turnOfShow = 0;

  const body = el("div", { class: "ai-body" });
  const title = el("h2", { class: "ai-title" });
  const backButton = tool("back", "Назад", () => goBack());
  const newButton = tool("plus", "Новый разговор", () => show("talk", {}, { isRoot: true }));
  const listButton = tool("clock", "Прошлые разговоры", () => show("talks"));
  const moreButton = tool("more", "Ещё", () => openMore());
  const wideButton = tool("wide", "На весь экран", () => {
    const isWide = node.classList.toggle("is-wide");
    wideButton.setAttribute("aria-pressed", String(isWide));
  }, { class: "ai-tool ai-widen", "aria-pressed": "false" });
  const problemLine = el("p", { class: "ai-problem", role: "alert", hidden: true });
  const node = el("aside", { class: "ai-panel", role: "dialog", "aria-label": "Мурка", hidden: true, tabIndex: -1 },
    el("header", { class: "ai-head" }, backButton, title, newButton, listButton, moreButton,
      wideButton, tool("close", "Закрыть Мурку", () => close())), problemLine, body);
  node.addEventListener("keydown", event => {
    // The keys of the page (Delete on a board, N in the tracker) must not hear what is typed here.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      trail.length ? goBack() : close();
    }
  });
  for (const name of ["paste", "copy", "cut", "wheel", "pointerdown"]) {
    node.addEventListener(name, event => event.stopPropagation());
  }
  let problemTimer = 0;
  function problem(text) {
    clearTimeout(problemTimer);
    problemLine.textContent = text;
    problemLine.hidden = !text;
    problemTimer = text ? setTimeout(() => problem(""), 9000) : 0;
  }
  const guard = work => (...given) => Promise.resolve().then(() => work(...given)).catch(error => problem(error.message || "Не вышло"));

  function addLook() {
    if (!document.querySelector("link[data-ai-look]")) {
      document.head.append(el("link", { rel: "stylesheet", href: new URL("assistant_panel.css", import.meta.url).href,
        "data-ai-look": true }));
    }
  }

  // ---------------------------------------------------------------- answers arrive
  function listen() {
    room ||= options.openRoom({ api: options.api, token: options.token, room: `person:${person}`, onMessage: news,
      onState: state => state === "open" && lookForAsked() });
  }
  // The question about a recording may have come while this page was closed. No assistant here: nothing to ask.
  async function lookForAsked() {
    const { sounds } = await call("ai_sound_asked", {}).catch(() => ({ sounds: [] }));
    sounds.forEach(({ id, person: by }) => news({ sound: id, state: "asked",
      by: options.people?.().find(known => known.id === by)?.name || by }));
  }
  function news(message) {
    if (message?.assistant) {
      waiting.get(message.assistant)?.look();
    }
    if (message?.sound) {
      listeners.forEach(listener => listener(message));
      if (message.state === "asked") {
        guard(() => askConsent(panel, message))();
      }
    }
  }
  const onSound = listener => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  // Any question by its number: the turn when it is over. A question that waits for a sleeping PC keeps waiting; the page may be closed
  // meanwhile.
  function wait(id, { signal, onWait = () => {} } = {}) {
    listen();
    const started = Date.now();
    return new Promise((resolve, reject) => {
      let last = started;
      const finish = (settle, value) => {
        clearInterval(timer);
        waiting.delete(id);
        settle(value);
      };
      const look = async () => {
        last = Date.now();
        try {
          const { turn } = await call("ai_turn", { id });
          ["done", "failed", "stopped"].includes(turn.status) && finish(resolve, turn);
        } catch (error) {
          error.status === 404 && finish(reject, error);
        }
      };
      const timer = setInterval(() => {
        onWait(Math.round((Date.now() - started) / 1000));
        if (Date.now() - started > LONGEST_MS) {
          finish(reject, new Error("Ответа пока нет. Он появится в этом разговоре"));
        } else if (Date.now() - last > POLL_MS) {
          look();
        }
      }, 1000);
      waiting.set(id, { look });
      signal?.addEventListener("abort", () => finish(reject, new Error("Вопрос снят")), { once: true });
    });
  }

  async function refresh() {
    const place = options.place?.();
    state = await call("ai_state", place ? { place: `${place.kind}:${place.id}` } : {});
    return state;
  }

  // ---------------------------------------------------------------- screens
  async function show(name, given = {}, { isRoot = false, isBack = false } = {}) {
    const mine = ++turnOfShow;
    problem("");
    current?.screen.leave?.();
    if (!isBack && current && !isRoot) {
      trail.push({ name: current.name, given: current.screen.given?.() || current.given });
    }
    if (isRoot) {
      trail = [];
    }
    body.replaceChildren(el("p", { class: "ai-note" }, "Открываю…"));
    try {
      state || await refresh();
      const screen = await SCREENS[name](panel, given);
      if (mine !== turnOfShow) {
        screen.leave?.();
        return;
      }
      current = { name, given, screen };
      title.replaceChildren(...(name === "talk" ? [faceOf(screen.look || state.look),
        screen.title || state.name] : [screen.title]));
      backButton.hidden = !trail.length;
      body.replaceChildren(...[screen.node].flat());
      body.dataset.screen = name;
      screen.shown?.();
    } catch (error) {
      if (mine === turnOfShow) {
        current = { name, given, screen: {} };
        title.textContent = state?.name || "Мурка";
        backButton.hidden = !trail.length;
        body.replaceChildren(el("p", { class: "ai-note" }, error.message || "Не открылось"), press("Попробовать снова", () => {
          state = null;
          show(name, given, { isBack: true });
        }));
      }
    }
  }
  function goBack() {
    const before = trail.pop();
    show(before?.name || "talk", before?.given || {}, { isBack: true, isRoot: !before });
  }

  function openMore() {
    const { parts = {}, is_owner: isOwner } = state || {};
    menu(moreButton, [parts.mates && ["Помощники", () => show("mates")], ["Умения", () => show("skills")],
      parts.sounds && ["Встречи и записи", () => show("meetings")],
      ["Память и пожелания", () => show("memory")], parts.alone && ["По расписанию", () => show("timers")],
        ["Что ждёт моего решения", () => show("runs", { state: "asks" })],
      parts.servers && ["Чужие программы", () => show("servers")],
        ["Расход", () => show("usage")], options.windowLink && !matchMedia("(pointer: coarse)").matches
          && ["В отдельном окне", () => window.open(options.windowLink(), "_blank", "popup,width=520,height=820")],
            ...(options.extraMenu?.() || []), isOwner && ["Настройки студии", () => show("owner")]]);
  }

  async function open(given = {}) {
    addLook();
    if (!node.isConnected) {
      document.body.append(node);
    }
    const wasOpen = isOpen;
    const before = document.activeElement;
    isOpen = true;
    node.hidden = false;
    document.documentElement.classList.add("ai-open");
    options.onOpen?.(true);
    wasOpen || Object.assign(node, { before });
    listen();
    const { screen = "talk", ...rest } = given;
    if (!wasOpen || Object.keys(given).length || !current) {
      state = null;
      await show(screen, screen === "talk" && !Object.keys(rest).length ? { talk: sessionStorage.getItem(SEEN) || "" } : rest,
        { isRoot: true });
    }
    node.contains(document.activeElement) || node.focus();
  }
  function close() {
    if (!isOpen) {
      return;
    }
    isOpen = false;
    current?.screen.leave?.();
    current = null;
    trail = [];
    node.hidden = true;
    document.documentElement.classList.remove("ai-open");
    options.onOpen?.(false);
    node.before?.isConnected && node.before.focus?.();
  }

  // A place of this service opens at once; a strange site only after its whole address was seen.
  function openPlace(link) {
    if (link.startsWith("sound:")) {
      return show("sound", { id: link.slice(6) });
    }
    if (!/^https?:/.test(link)) {
      return options.openLink(link);
    }
    const host = new URL(link).hostname;
    const ask = el("div", { class: "ai-card ai-ask", role: "alertdialog", "aria-label": "Открыть чужой сайт" }, el("p", {},
      `Открыть ${host}?`), el("code", {}, link), el("div", { class: "ai-row" }, press("Открыть", () => {
      window.open(link, "_blank", "noopener,noreferrer");
      ask.remove();
    }, { class: "ai-button is-main" }), press("Нет", () => ask.remove())));
    node.append(ask);
    ask.querySelector("button").focus();
    return null;
  }

  // A talk that stands inside the page itself (a block of a document), with its own helper: the same screen in a box of the page.
  async function embed(given) {
    addLook();
    listen();
    state || await refresh();
    const box = el("div", { class: "ai-panel is-embedded" });
    const line = el("p", { class: "ai-problem", role: "alert", hidden: true });
    const say = text => {
      line.textContent = text;
      line.hidden = !text;
    };
    const own = { ...panel, state, remember: () => {}, setTitle: () => {}, problem: say,
      show: (name, more) => open({ screen: name, ...more }),
      guard: work => (...args) => Promise.resolve().then(() => work(...args)).catch(error => say(error.message || "Не вышло")) };
    const screen = await talkScreen(own, given);
    box.append(el("header", { class: "ai-head" }, el("h3", { class: "ai-title" }, faceOf(screen.look || state.look), screen.title || state.name)), line, el("div", { class: "ai-body", "data-screen": "talk" }, ...[screen.node].flat()));
    for (const name of ["keydown", "paste", "copy", "cut", "pointerdown", "input", "beforeinput"]) {
      box.addEventListener(name, event => event.stopPropagation());
    }
    return box;
  }

  // The question about a recording can be read aloud in a room with one computer.
  const speak = globalThis.speechSynthesis ? text => speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text),
    { lang: "ru-RU" })) : null;
  const panel = { ...options, speak, node, openPlace, open, close, embed, news, wait, show, goBack, refresh, problem, guard, onSound,
    setTitle: text => (title.textContent = text), remember: talk => sessionStorage.setItem(SEEN, talk || ""),
    toggle: () => (isOpen ? close() : open()), listen, get state() {
      return state;
    }, get isOpen() {
      return isOpen;
    } };
  return panel;
}
