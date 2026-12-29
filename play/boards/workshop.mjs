// A meeting on an open board (server: Tools/Boards/core/workshop.mjs): timer, voting, private mode.
// Lives in a row of pills under the top bar.
import { TRAITS } from "./shared/objects.mjs";
import { boundsOf } from "./shared/geometry.mjs";
import { TIMER_MUSIC } from "./shared/meeting_words.mjs";
import { call } from "./api.mjs";
import { element, iconButton, openMenu, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { isSilent, TimerMusic } from "./meeting_sound.mjs";
import { openVoters, openVotingForm, openVotingResult, openVotings } from "./meeting_voting.mjs";
import { announce } from "./speech.mjs";

const VOTABLE = TRAITS.votable;
const BADGES = 200;
const SMALLEST_SIDE = 26;
const TIMER_CHOICES = [1, 3, 5, 10, 15, 30];
const SMALL_CLOCK = "boards.timer.small";
const MUSIC = "boards.timer.music";

const clockText = milliseconds => {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

// Three soft notes made here: no file to load. Works after the first press on the page, as every sound in a browser.
function ring() {
  if (isSilent()) {
    return;
  }
  try {
    const audio = new AudioContext();
    [0, 0.22, 0.44].forEach((delay, index) => {
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.frequency.value = [660, 880, 1100][index];
      volume.gain.setValueAtTime(0.0001, audio.currentTime + delay);
      volume.gain.exponentialRampToValueAtTime(0.15, audio.currentTime + delay + 0.03);
      volume.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + delay + 0.4);
      tone.connect(volume).connect(audio.destination);
      tone.start(audio.currentTime + delay);
      tone.stop(audio.currentTime + delay + 0.45);
    });
    setTimeout(() => audio.close(), 1500);
  } catch {
    // No sound on this device: the words say the same.
  }
}

export class Workshop {
  constructor(screen) {
    this.screen = screen;
    this.voting = null;
    this.shownResult = "";
    this.row = element("div", { class: "meetingbar" });
    this.badges = element("div", { class: "ballots" });
    screen.canvas.after(this.badges);
    screen.page.append(this.row);
    const { signal } = screen.stop;
    screen.store.addEventListener("meeting", () => this.changed(), { signal });
    screen.store.addEventListener("synced", () => this.voting?.open && this.readVoting(), { signal });
    screen.store.addEventListener("objects", () => this.showBadges(), { signal });
    this.ticker = setInterval(() => this.tick(), 250);
    this.music = new TimerMusic(() => this.show());
    this.countdown = element("div", { class: "countdown", role: "status", hidden: true });
    screen.page.append(this.countdown);
    this.changed(true);
  }

  close() {
    clearInterval(this.ticker);
    this.music.stop();
  }

  get meeting() {
    return this.screen.store.meeting || {};
  }

  now() {
    return Date.now() + this.screen.store.clockShift;
  }

  async ask(operation, given = {}) {
    try {
      const answer = await call(operation, { board: this.screen.boardId, ...given });
      this.screen.store.hurry();
      return answer;
    } catch (error) {
      toast(error.message, { isBad: true });
      return null;
    }
  }

  changed(isFirst = false) {
    const { voting } = this.meeting;
    if (!voting) {
      this.voting = null;
    } else if (this.voting?.id !== voting.id || this.voting.open) {
      // A result that was over before this page opened is found in the menu; it does not lie on the board of everybody who comes later.
      this.readVoting(isFirst);
    }
    this.show();
  }

  async readVoting(isFirst = false) {
    if (this.isReading) {
      this.readAgain = true;
      return;
    }
    this.isReading = true;
    const wasOpen = this.voting?.open;
    try {
      this.voting = await call("voting", { board: this.screen.boardId, id: this.meeting.voting.id });
      if (!this.voting.open && (wasOpen || !isFirst) && this.shownResult !== this.voting.id) {
        this.shownResult = this.voting.id;
        toast(`Голосование закончено: ${this.voting.title}`, { action: "Итог", onAction: () => this.openResult(this.voting) });
      }
    } catch (error) {
      if (!error.isOffline) {
        this.voting = null;
      }
    }
    this.isReading = false;
    this.show();
    this.showBadges();
    if (this.readAgain) {
      this.readAgain = false;
      this.readVoting();
    }
  }

  // ---------------------------------------------------------------- the row under the top bar

  show() {
    const { timer, private: closed } = this.meeting;
    const { canEdit, canDiscuss } = this.screen.store;
    const pills = [];
    if (timer) {
      pills.push(this.timerPill(timer, canEdit));
    }
    if (closed) {
      pills.push(this.privatePill(closed, canEdit));
    }
    if (this.voting?.open) {
      const { title, left, votes, voted, done, is_done: isDone } = this.voting;
      pills.push(element("div", { class: "pill voting" }, icon("vote", 18), element("span", { class: "words" }, title),
        element("b", { "data-left": left }, `голоса: ${left} из ${votes}`), element("span", { class: "muted" }, `голосуют: ${voted}`),
        element("button", { type: "button", class: "ghost small", "data-action": "voting-people", title: "Кто сколько отдал",
          onclick: () => openVoters(this.voting) }, `готовы: ${done}`),
        this.voting.until ? this.votingClock = element("b", { class: "clock" }, "") : null,
        canDiscuss ? element("button", { type: "button", class: "ghost small", "data-action": "voting-done", "aria-pressed": String(isDone),
          onclick: async () => this.takeVoting(await this.ask("voting_done", { on: !isDone })) }, isDone
            ? "Ещё подумаю" : "Я закончил") : null,
        canEdit ? element("button", { type: "button", class: "ghost small", "data-action": "voting-end",
          onclick: () => this.ask("voting_end") },
          "Закончить") : null));
    } else if (this.voting && this.shownResult === this.voting.id) {
      pills.push(element("div", { class: "pill voting" }, icon("vote", 18), element("span", { class: "words" },
        `Итог: ${this.voting.title}`),
        element("button", { type: "button", class: "ghost small", "data-action": "voting-result",
          onclick: () => this.openResult(this.voting) },
          "Список"),
        iconButton("close", "Убрать итог с доски", () => {
          this.shownResult = "";
          this.show();
          this.showBadges();
        }, { "data-action": "result-hide" })));
    }
    this.row.replaceChildren(...pills, ...this.screen.meeting?.pills() || []);
    this.tick();
  }

  // The clock itself is the button of its size: only the digits, or everything.
  timerPill(timer, canEdit) {
    const isSmall = localStorage.getItem(SMALL_CLOCK) === "1";
    this.clockNode = element("b", { class: "clock", role: "timer" }, "");
    const face = element("button", { type: "button", class: "clockbutton", "data-action": "timer-size",
      title: isSmall ? "Показать кнопки таймера" : "Оставить только время", onclick: () => {
        localStorage.setItem(SMALL_CLOCK, isSmall ? "" : "1");
        this.show();
      } }, icon("clock", 18), this.clockNode);
    const silent = isSilent();
    const sound = this.music.isWaiting
      ? element("button", { type: "button", class: "ghost small", "data-action": "timer-wake", onclick: () => this.music.wake() },
        "Включить звук")
      : iconButton(silent ? "silent" : "sound", silent ? "Звук таймера выключен у вас. Включить" : "Выключить звук таймера у себя",
        () => this.music.setSilent(!silent), { "data-action": "timer-sound", "aria-pressed": String(!silent) });
    return element("div", { class: `pill timer${isSmall ? " is-small" : ""}` }, face, ...(isSmall ? [] : [sound, ...(canEdit ? [
      timer.ends ? iconButton("pause", "Пауза", () => this.ask("timer", { action: "pause" }), { "data-action": "timer-pause" })
        : iconButton("play", "Дальше", () => this.ask("timer", { action: "resume" }), { "data-action": "timer-resume" }),
      element("button", { type: "button", class: "ghost small", title: "Добавить минуту", "data-action": "timer-add",
        onclick: () => this.ask("timer", { action: "add", minutes: 1 }) }, "+1 мин"),
      iconButton("close", "Убрать таймер", () => this.ask("timer", { action: "stop" }), { "data-action": "timer-stop" })] : [])]));
  }

  privatePill(closed, canEdit) {
    const isMine = closed.byId === this.screen.store.me.id;
    const mayEnd = canEdit && (closed.ender !== "starter" || isMine || this.screen.store.me.level === "manage");
    const words = closed.isNameless ? "Личный режим: имён не узнает никто" : "Личный режим: чужие новые стикеры закрыты";
    return element("div", { class: "pill private" }, icon("lock", 18), element("span", { class: "privatewords" }, words),
      mayEnd ? element("button", { type: "button", class: "ghost small", "data-action": "private-off",
        onclick: () => this.ask("private_mode", { on: false }) }, "Открыть всем") : null,
      canEdit ? iconButton("more", "Как открыть", event => openMenu(event.currentTarget, [
        mayEnd ? { name: "private-count", icon: "clock", label: "Открыть всем через 5 секунд",
          run: () => this.ask("private_mode", { on: false, countdown: true }) } : null,
        { name: "private-mine", icon: "unlock", label: "Открыть только мои стикеры", run: async () => {
          const answer = await this.ask("private_show");
          answer && toast(answer.shown ? `Ваши стикеры видны всем: ${answer.shown}` : "Ваших закрытых стикеров нет");
        } },
      ]), { "data-action": "private-more" }) : null);
  }

  takeVoting(answer) {
    if (answer) {
      this.voting = answer;
      this.show();
      this.showBadges();
    }
  }

  tick() {
    const { timer } = this.meeting;
    this.countDown();
    const isRunning = !!timer?.ends && timer.ends > this.now();
    this.music.play(isRunning ? timer.music : "");
    if (timer && this.clockNode) {
      const left = timer.ends ? timer.ends - this.now() : timer.left;
      this.clockNode.textContent = left > 0 ? clockText(left) : "Время вышло";
      this.clockNode.closest(".pill").classList.toggle("over", left <= 0);
      if (left <= 0 && this.wasRunning === timer.ends) {
        ring();
        toast("Время вышло");
        this.wasRunning = 0;
      } else if (left > 0) {
        this.wasRunning = timer.ends || 0;
      }
    }
    if (this.voting?.open && this.voting.until) {
      const left = this.voting.until - this.now();
      this.votingClock.textContent = clockText(left);
      if (left <= 0 && !this.isReading) {
        this.readVoting();
      }
    }
  }

  // Five, four, three … on the pages of everybody; then the board itself brings the open stickies.
  countDown() {
    const opens = this.meeting.private?.opens;
    const left = opens ? Math.ceil((opens - this.now()) / 1000) : 0;
    this.countdown.hidden = left <= 0;
    if (left > 0 && this.countdown.textContent !== String(left)) {
      this.countdown.textContent = String(left);
      announce(String(left));
    }
    if (opens && left <= 0 && this.openedAt !== opens) {
      this.openedAt = opens;
      this.screen.store.hurry();
    }
  }

  // ---------------------------------------------------------------- votes lie on the objects themselves

  showBadges() {
    const { store } = this.screen;
    const { voting } = this;
    const isResult = !!voting && !voting.open && this.shownResult === voting.id;
    if (!voting || (!voting.open && !isResult) || store.shownVersion) {
      this.badges.replaceChildren();
      this.placed = [];
      return;
    }
    const allowed = new Set(voting.objects);
    const counts = isResult ? new Map(voting.results.map(result => [result.object, result.count])) : null;
    const most = isResult ? Math.max(0, ...counts.values()) : 0;
    const chosen = [...store.objects.values()].filter(object => VOTABLE.includes(object.type)
      && (isResult ? counts.has(object.id) : allowed.size ? allowed.has(object.id) : object.type !== "frame")).slice(0, BADGES * 5);
    this.placed = chosen.map(object => {
      const node = isResult ? element("span", { class: `ballot result${counts.get(object.id) === most ? " best" : ""}` },
        String(counts.get(object.id)))
        : this.ballotOf(object.id, voting.mine[object.id] || 0);
      node.dataset.ballot = object.id;
      return { object, node };
    });
    this.badges.replaceChildren(...this.placed.map(entry => entry.node));
    this.place();
  }

  ballotOf(object, count) {
    const { canDiscuss } = this.screen.store;
    const vote = step => () => this.vote(object, count + step);
    return element("span", { class: `ballot${count ? " mine" : ""}` },
      count ? element("button", { type: "button", "aria-label": "Забрать голос", "data-vote": "-1", onclick: vote(-1) }, "−") : null,
      count ? element("b", {}, String(count)) : null,
      canDiscuss && this.voting.left > 0 && count < (this.voting.most || Infinity)
        ? element("button", { type: "button", "aria-label": "Отдать голос", "data-vote": "1",
        onclick: vote(1) }, "+")
        : null);
  }

  async vote(object, count) {
    this.takeVoting(await this.ask("ballot", { object, count }));
  }

  // Runs after every frame of the canvas.
  place() {
    if (!this.placed?.length) {
      return;
    }
    const { view, store } = this.screen;
    let shown = 0;
    for (const { object, node } of this.placed) {
      const box = boundsOf(store.objects.get(object.id) || object);
      const [left, top] = view.toScreen(box.x + box.width, box.y);
      const isNear = left > -40 && top > -40 && left - box.width * view.camera.zoom < view.width && top < view.height
        && Math.min(box.width, box.height) * view.camera.zoom > SMALLEST_SIDE && shown < BADGES;
      node.hidden = !isNear;
      if (isNear) {
        shown += 1;
        node.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px) translate(-70%, -50%)`;
      }
    }
  }

  // ---------------------------------------------------------------- windows

  openMeeting(anchor) {
    const { live, tools, meeting } = this.screen;
    const { timer, private: closed } = this.meeting;
    const may = tool => this.screen.store.canEdit && meeting.may(tool);
    meeting.open(anchor, [["Сказать", [
      { name: "reaction", sign: "smile", label: "Реакция", run: () => live.reactionMenu(anchor) }]],
    ["Вести", [
      may("bring") ? { name: "come", sign: "people", label: "Позвать всех", run: () => live.callEverybody() } : null,
      may("timer") ? { name: "timer", sign: "clock", label: timer ? "Новый таймер" : "Таймер", run: () => this.openTimer(anchor) } : null,
      may("voting") && !this.voting?.open ? { name: "voting", sign: "vote", label: "Голосование",
        run: () => this.openVotingForm([...tools.selection]) } : null,
      may("hidden") ? { name: "private", sign: closed ? "unlock" : "lock", label: closed ? "Открыть всем" : "Личный режим",
        run: () => (closed ? this.ask("private_mode", { on: false }) : this.openPrivate(anchor)) } : null]],
    ["Что было", [{ name: "results", sign: "history", label: "Голосования", run: () => openVotings(this) }]]]);
  }

  // What is hidden is said before it begins: whether names come back, who opens the stickies.
  openPrivate(anchor) {
    const nameless = element("input", { type: "checkbox", name: "nameless" });
    const isMine = element("input", { type: "checkbox", name: "starter" });
    const form = element("form", { class: "menupanel", onsubmit: event => {
      event.preventDefault();
      close();
      this.ask("private_mode", { on: true, nameless: nameless.checked, ender: isMine.checked ? "starter" : "" });
    } }, element("b", {}, "Личный режим"), element("p", { class: "muted" }, "Новые стикеры видит только автор, пока их не откроют."),
    element("label", { class: "check" }, nameless, element("span", {}, "Без имён, и потом тоже никто не узнает, кто писал")),
    element("label", { class: "check" }, isMine, element("span", {}, "Открыть смогу только я и владельцы доски")),
    element("button", { type: "submit", class: "primary", "data-action": "private-start" }, "Начать"));
    const close = openMenu(anchor, [form]);
  }

  openTimer(anchor) {
    const other = element("input", { type: "number", min: 1, max: 600, placeholder: "минут", "aria-label": "Сколько минут",
      inputmode: "numeric" });
    const music = element("select", { "aria-label": "Музыка таймера", "data-action": "timer-music",
      onchange: () => localStorage.setItem(MUSIC, music.value) },
      element("option", { value: "" }, "Без музыки"), Object.entries(TIMER_MUSIC).map(([name, label]) => element("option", { value: name },
      `Музыка: ${label.toLowerCase()}`)));
    music.value = localStorage.getItem(MUSIC) || "";
    const start = minutes => this.ask("timer", { action: "start", minutes, music: music.value });
    openMenu(anchor, [element("div", { class: "menuform" }, music),
      ...TIMER_CHOICES.map(minutes => ({ name: `minutes-${minutes}`, icon: "clock",
      label: `${minutes} мин`, run: () => start(minutes) })),
      element("form", { class: "menuform", onsubmit: event => {
        event.preventDefault();
        if (Number(other.value) > 0) {
          start(Number(other.value));
          document.querySelector(".menu")?.remove();
        }
      } }, other, element("button", { type: "submit", class: "primary small" }, "Пуск"))]);
  }

  openVotingForm(chosen, given = {}) {
    const isVotable = id => VOTABLE.includes(this.screen.store.objects.get(id)?.type);
    openVotingForm(this, { objects: chosen.filter(isVotable), isVotable, ...given });
  }

  async startVoting(given) {
    this.takeVoting(await call("voting_start", { board: this.screen.boardId, ...given }));
    this.screen.store.hurry();
  }

  openResult(voting) {
    openVotingResult(this, voting);
  }

  // A result out of the list lies on the board again until it is taken off.
  showPast(voting) {
    this.voting = voting;
    this.shownResult = voting.id;
    this.show();
    this.showBadges();
    this.openResult(voting);
  }

  forgetPast(id) {
    if (this.shownResult === id) {
      this.shownResult = "";
      this.voting = null;
      this.show();
      this.showBadges();
    }
  }
}
