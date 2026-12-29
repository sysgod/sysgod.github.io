// Activities on an open board: what goes on now, the side panel where people answer and the leader leads, the door for phones.
// Server: Tools/Boards/core/activities.mjs and activity_door.mjs. The answers never lie in the objects, so the page asks for them itself.
import { ACTIVITY_KINDS, isStepped, readActivity } from "./shared/activity_rules.mjs";
import { forgetLiveStates, liveState, setLiveState } from "./shared/live_states.mjs";
import { answerNode, headNodes, mayAnswer, resultsNode, secondsLeft } from "./activity_answer.mjs";
import { openActivityForm } from "./activity_form.mjs";
import { call, isGuest } from "./api.mjs";
import { confirmDialog, element, openDialog, toast } from "./dom.mjs";
import { qrNode } from "./display.mjs";

const REFRESH_MS = 1500;
const DOOR_MS = 4000;
const RUNNING = ["lobby", "open", "shown"];
const joinAddress = code => `${location.origin}${location.pathname}#/join/${code}`;

// Whoever came by a link or from outside answers; the people of the studio who may change the board lead.
export const mayLead = ({ store }) => store.mayEdit && !isGuest() && store.me.role !== "guest";

// The service must know a thing before it is asked about it: what was just made or changed goes out first.
export async function askSaved(screen, operation, given) {
  const { store } = screen;
  for (let i = 0; i < 50 && store.unsentCount; i++) {
    store.hurry();
    await new Promise(done => setTimeout(done, 100));
  }
  const answer = await call(operation, { board: screen.boardId, ...given });
  store.hurry();
  return answer;
}

export class Activities {
  constructor(screen) {
    Object.assign(this, { screen, shown: "", node: null, known: {}, readAt: 0 });
    const { store, stop: { signal } } = screen;
    store.addEventListener("meeting", () => this.heard(), { signal });
    store.addEventListener("synced", () => this.isLively && this.refreshSoon(), { signal });
    store.addEventListener("objects", ({ detail }) => (!detail?.ids || detail.ids.has?.(this.shown)) && this.show(), { signal });
    this.ticker = setInterval(() => this.tick(), 500);
    this.known = this.marks;
    if (Object.keys(this.marks).length || [...store.objects.values()].some(object => object.type === "activity")) {
      this.readAll(true);
    }
  }

  close() {
    clearInterval(this.ticker);
    clearTimeout(this.waiting);
    this.isClosed = true;
    forgetLiveStates();
  }

  get marks() {
    return this.screen.store.meeting?.activities || {};
  }

  get isLively() {
    return Object.values(this.marks).some(mark => RUNNING.includes(mark.state)) || (this.shown
      && RUNNING.includes(liveState(this.shown)?.state));
  }

  now() {
    return Date.now() + this.screen.store.clockShift;
  }

  // ---------------------------------------------------------------- the news

  heard() {
    const before = this.known;
    this.known = this.marks;
    const changed = Object.entries(this.known).filter(([id, mark]) => before[id]?.at !== mark.at);
    const gone = Object.keys(before).filter(id => !this.known[id]);
    gone.forEach(id => this.take({ object: id }, true));
    for (const [id, { state }] of changed) {
      const object = this.screen.store.objects.get(id);
      if (object && ["open", "lobby"].includes(state) && !RUNNING.includes(before[id]?.state) && this.startedHere !== id
        && this.shown !== id) {
        this.invite(object);
      }
    }
    (changed.length || gone.length) && this.readAll();
  }

  invite(object) {
    toast(`Занятие: ${readActivity(object).question || ACTIVITY_KINDS[object.activity]?.label}`, { action: "Ответить",
      onAction: () => this.open(object.id) });
  }

  async readAll(isFirst = false) {
    this.readAt = Date.now();
    try {
      const { activities } = await call("activities", { board: this.screen.boardId });
      if (this.isClosed) {
        return;
      }
      activities.forEach(state => this.take(state));
      const running = isFirst && activities.find(state => state.accepts && !state.mine.answered);
      running && this.screen.store.objects.has(running.object) && this.invite(this.screen.store.objects.get(running.object));
    } catch (error) {
      error.isOffline || console.warn(error.message);
    }
  }

  // Many people answer at once: this page asks again at most once in a second and a half.
  refreshSoon() {
    this.waiting ||= setTimeout(() => {
      this.waiting = 0;
      this.readAll();
    }, Math.max(0, this.readAt + REFRESH_MS - Date.now()));
  }

  take(state, isGone = false) {
    const { store, view } = this.screen;
    setLiveState(state.object, isGone ? undefined : state);
    if (store.objects.has(state.object)) {
      view.scene.changed([state.object]);
      view.invalidate();
    }
    this.shown === state.object && this.show();
  }

  tick() {
    const state = liveState(this.shown);
    const left = state && secondsLeft(state, this.now());
    if (this.clock) {
      this.clock.textContent = left === null || left === undefined ? "" : `Осталось: ${left} с`;
    }
    // The time ran out by itself: the service opens the results from this moment on.
    const isOver = Object.keys(this.marks).some(id => {
      const other = liveState(id);
      return other?.accepts && secondsLeft(other, this.now()) === 0;
    });
    isOver && this.refreshSoon();
  }

  // ---------------------------------------------------------------- the panel

  open(id) {
    this.shown = id;
    this.key = "";
    document.getElementById("toasts").replaceChildren();   // the call to this very activity would lie over its buttons on a phone
    this.node = element("div", { class: "activitypanel", "data-activity": id });
    this.screen.side.open("activity");
    this.show();
    liveState(id) || this.readOne();
  }

  build() {
    return [this.node || element("p", { class: "muted" }, "Нажмите на занятие на доске.")];
  }

  sideChanged(kind) {
    if (kind !== "activity") {
      this.shown = "";
      this.node = null;
    }
  }

  async readOne() {
    try {
      this.take(await askSaved(this.screen, "activity", { object: this.shown }));
    } catch (error) {
      this.node?.replaceChildren(element("p", { class: "problem" }, error.message));
    }
  }

  // The fields of the answer stay while the numbers around them change: a word somebody is writing is never taken away.
  show() {
    const state = liveState(this.shown);
    const object = this.screen.store.objects.get(this.shown);
    if (!this.node || !state) {
      return;
    }
    if (!object) {
      this.node.replaceChildren(element("p", { class: "muted" }, "Это занятие убрали с доски."));
      return;
    }
    const { canDiscuss } = this.screen.store;
    const leads = mayLead(this.screen);
    const own = readActivity(object);
    const key = [state.state, state.step, state.accepts, state.mine.answered, state.shows, canDiscuss, leads].join();
    if (this.key !== key) {
      this.key = key;
      this.head = element("div", { class: "activityhead" });
      this.clock = element("p", { class: "activityclock", role: "timer" });
      this.body = element("div", { class: "activityresults" });
      const answers = !state.accepts ? null : !canDiscuss ? element("p", { class: "muted" },
        "Отвечают те, кому на этой доске можно комментировать.")
        : mayAnswer(state) ? answerNode(state, value => this.send(value)) : null;
      this.node.replaceChildren(...[this.head, this.clock, answers, this.body, leads ? this.leaderNode(object, own, state)
        : null].filter(Boolean));
      this.tick();
    }
    this.head.replaceChildren(...headNodes(state, own));
    const waits = state.people?.length && !state.results ? [element("p", { class: "muted", "data-part": "who" },
      `Уже ответили: ${state.people.join(", ")}`)]
      : [];
    this.body.replaceChildren(...(state.results ? [resultsNode(state, this.screen.view.theme, own), ...this.estimateWords(state)] : waits));
  }

  estimateWords({ kind, results }) {
    if (kind !== "estimate") {
      return [];
    }
    return [element("p", {}, results.isAgreed ? "Все поставили одинаково" : results.average === undefined ? "Чисел нет"
      : `Среднее: ${String(results.average).replace(".", ",")}, середина: ${results.middle}`),
    results.people.length ? element("p", { class: "muted" }, results.people.map(({ name, value }) => `${name}: ${value}`).join(", "))
      : null].filter(Boolean);
  }

  async send(value) {
    const { step } = liveState(this.shown);
    await askSaved(this.screen, "activity_answer", { object: this.shown, step, answer: { value } });
    await this.readOne();
  }

  // ---------------------------------------------------------------- the leader

  async run(action, more = {}) {
    try {
      this.startedHere = this.shown;
      const state = await askSaved(this.screen, "activity_run", { object: this.shown, action, step: liveState(this.shown)?.step || "",
        ...more });
      this.take(action === "again" ? { ...state, mine: { answered: false } } : state);
    } catch (error) {
      toast(error.message, { isBad: true });
      this.readOne();
    }
  }

  leaderNode(object, config, state) {
    const button = (label, action, run, kind = "ghost") => element("button", { type: "button", class: kind,
      "data-action": `activity-${action}`,
      onclick: run }, label);
    const go = (label, action, kind) => button(label, action, () => this.run(action), kind);
    const isLast = config.steps.at(-1)?.key === state.step;
    const isSingle = !isStepped(state.kind);
    const main = {
      ready: [go("Начать", "start", "primary"), button("Изменить", "edit", () => openActivityForm(this.screen, state.kind, object))],
      lobby: [go("Первый вопрос", "next", "primary"), go("Закончить", "finish")],
      open: [go(isSingle ? "Закончить" : "Открыть ответы", "stop", "primary")],
      shown: [go(isLast ? "Закончить" : state.kind === "quiz" ? "Следующий вопрос" : "Следующая задача", "next", "primary"),
        state.kind === "estimate" ? go("Оценить ещё раз", "repeat") : null, isLast ? null : go("Закончить", "finish")],
      closed: [state.answered ? button("Ответы в таблицу", "to-table", () => this.export("table"), "primary") : null,
        state.answered ? button("Ответы стикерами", "to-stickies", () => this.export("stickies")) : null,
        isSingle ? go("Собирать дальше", "start") : null,
        button("Начать заново", "again", () => confirmDialog("Начать заново?",
          "Все ответы этого занятия сотрутся навсегда. Вопрос останется.",
          "Стереть ответы", () => this.run("again")))],
    }[state.state];
    return element("section", { class: "leader", "aria-label": "Ведущему" }, element("h3", {}, "Ведущему"),
      state.state === "shown" && state.kind === "estimate" ? this.finalNode(config, state) : null, element("div", { class: "actions" },
        main.filter(Boolean),
        isSingle && state.state !== "ready" ? go(state.shows ? "Скрыть ответы" : "Показать ответы", state.shows ? "hide" : "show") : null,
        RUNNING.includes(state.state) && state.kind !== "estimate" ? button("С телефона", "door", () => this.openDoor()) : null));
  }

  // The team has talked it over: one press writes the number on the card.
  finalNode(config, state) {
    const done = config.steps.find(step => step.key === state.step)?.done;
    return element("div", { class: "stack" }, element("p", {}, "Записать на карточку:"), element("div", { class: "marks wide" },
      state.options
      .map(option => element("button", { type: "button", class: "answerbutton", "aria-pressed": String(String(done) === option.text),
        "data-final": option.text,
        onclick: async ({ currentTarget }) => {
          try {
            const put = await askSaved(this.screen, "estimate_set", { object: this.shown, target: state.step, value: option.text });
            currentTarget.parentElement.querySelectorAll("button").forEach(node => node.setAttribute("aria-pressed",
              String(node === currentTarget)));
            toast(put.note || `Оценка ${option.text} на карточке «${put.target}»`);
          } catch (error) {
            toast(error.message, { isBad: true });
          }
        } }, option.text))));
  }

  async export(to) {
    try {
      const made = await askSaved(this.screen, "activity_export", { object: this.shown, to });
      const wanted = made.id || made.frame?.id;
      toast(`${to === "table" ? "Строк в таблице" : "Стикеров"}: ${made.count}${made.left ? `, не вошло: ${made.left}` : ""}`,
        { action: "Показать",
        onAction: () => {
          const object = this.screen.store.objects.get(wanted);
          object && this.screen.showObject(object);
        } });
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  }

  // ---------------------------------------------------------------- phones

  async openDoor() {
    const object = this.shown;
    const ask = given => askSaved(this.screen, "join_open", { object, ...given });
    let clock = 0;
    try {
      const door = await ask({});
      const address = joinAddress(door.code);
      const phones = element("p", { class: "muted", role: "status", "data-part": "phones" });
      const tell = ({ phones: count }) => {
        phones.textContent = count === undefined ? "Вход закрыт" : `Вошли с телефона: ${count}`;
      };
      const shows = element("input", { type: "checkbox", checked: door.shows, "data-part": "door-shows",
        onchange: () => ask({ shows: shows.checked })
        .catch(error => toast(error.message, { isBad: true })) });
      const close = openDialog("Ответить с телефона", element("div", { class: "door" }, qrNode(address, "Адрес занятия"),
        element("div", { class: "stack" }, element("p", {},
          `Наведите камеру или откройте ${location.host}${location.pathname}#/join и введите:`),
          element("output", { class: "doorcode", "data-code": door.code }, `${door.code.slice(0, 3)} ${door.code.slice(3)}`), phones,
          element("p", { class: "muted" },
            "Входить в студию не нужно. Гость видит только вопрос: ни доски, ни людей. Код живёт, пока идёт занятие."),
          element("label", { class: "settingrow" }, shows, element("span", {}, "Показывать итоги на телефонах. В тесте гости увидят имена лучших")),
          element("div", { class: "actions" }, element("button", { type: "button", class: "ghost", "data-action": "door-copy",
            onclick: async () => {
            await navigator.clipboard.writeText(address).catch(() => {});
            toast("Ссылка скопирована");
          } }, "Скопировать ссылку"), element("button", { type: "button", class: "danger", "data-action": "door-close",
            onclick: async () => {
            await ask({ on: false }).catch(() => {});
            close();
            toast("Вход с телефонов закрыт");
          } }, "Закрыть вход")))), { wide: true, onClose: () => clearInterval(clock) });
      tell(door);
      clock = setInterval(async () => {
        const state = await call("activity", { board: this.screen.boardId, object }).catch(() => null);
        state && tell(state.door || {});
      }, DOOR_MS);
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  }
}
