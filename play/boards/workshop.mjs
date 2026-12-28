// A meeting on an open board (server: Tools/Boards/core/workshop.mjs): timer, voting, private mode.
// Lives in a row of pills under the top bar.
import { boundsOf } from "./shared/geometry.mjs";
import { call } from "./api.mjs";
import { element, field, formDialog, iconButton, openDialog, openMenu, timeAgo, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";

const VOTABLE = ["sticky", "shape", "text", "picture", "card", "link", "wiki", "frame"];
const BADGES = 200;
const SMALLEST_SIDE = 26;
const TIMER_CHOICES = [1, 3, 5, 10, 15, 30];

const clockText = milliseconds => {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

// Three soft notes made here: no file to load. Works after the first press on the page, as every sound in a browser.
function ring() {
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
    this.changed(true);
  }

  close() {
    clearInterval(this.ticker);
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
    const { canEdit } = this.screen.store;
    const pills = [];
    if (timer) {
      this.clockNode = element("b", { class: "clock", role: "timer" }, "");
      pills.push(element("div", { class: "pill timer" }, icon("clock", 18), this.clockNode, ...(canEdit ? [
        timer.ends ? iconButton("pause", "Пауза", () => this.ask("timer", { action: "pause" }), { "data-action": "timer-pause" })
          : iconButton("play", "Дальше", () => this.ask("timer", { action: "resume" }), { "data-action": "timer-resume" }),
        element("button", { type: "button", class: "ghost small", title: "Добавить минуту", "data-action": "timer-add",
          onclick: () => this.ask("timer", { action: "add", minutes: 1 }) }, "+1 мин"),
        iconButton("close", "Убрать таймер", () => this.ask("timer", { action: "stop" }), { "data-action": "timer-stop" })] : [])));
    }
    if (closed) {
      pills.push(element("div", { class: "pill private" }, icon("lock", 18),
        element("span", {}, "Личный режим: чужие новые стикеры закрыты"),
        canEdit ? element("button", { type: "button", class: "ghost small", "data-action": "private-off",
          onclick: () => this.ask("private_mode", { on: false }) }, "Открыть всем") : null));
    }
    if (this.voting?.open) {
      const { title, left, votes, voted } = this.voting;
      pills.push(element("div", { class: "pill voting" }, icon("vote", 18), element("span", { class: "words" }, title),
        element("b", { "data-left": left }, `голоса: ${left} из ${votes}`), element("span", { class: "muted" }, `голосуют: ${voted}`),
        this.voting.until ? this.votingClock = element("b", { class: "clock" }, "") : null,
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
    this.row.replaceChildren(...pills);
    this.tick();
  }

  tick() {
    const { timer } = this.meeting;
    if (timer && this.clockNode) {
      const left = timer.ends ? timer.ends - this.now() : timer.left;
      this.clockNode.textContent = left > 0 ? clockText(left) : "Время вышло";
      this.clockNode.parentElement.classList.toggle("over", left <= 0);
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
      canDiscuss && this.voting.left > 0 ? element("button", { type: "button", "aria-label": "Отдать голос", "data-vote": "1",
        onclick: vote(1) }, "+")
        : null);
  }

  async vote(object, count) {
    const answer = await this.ask("ballot", { object, count });
    if (answer) {
      this.voting = answer;
      this.show();
      this.showBadges();
    }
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
    const { store, live, tools } = this.screen;
    const { timer, private: closed } = this.meeting;
    const { canEdit } = store;
    openMenu(anchor, [
      { name: "reaction", icon: "smile", label: "Реакция", run: () => live.reactionMenu(anchor) },
      canEdit ? { name: "come", icon: "people", label: "Позвать всех сюда", run: () => live.callEverybody() } : null,
      canEdit ? { name: "timer", icon: "clock", label: timer ? "Новый таймер" : "Таймер", run: () => this.openTimer(anchor) } : null,
      canEdit && !this.voting?.open ? { name: "voting", icon: "vote", label: "Голосование",
        run: () => this.openVotingForm([...tools.selection]) } : null,
      canEdit ? { name: "private", icon: closed ? "unlock" : "lock", label: closed ? "Открыть стикеры всем" : "Личный режим",
        run: () => this.ask("private_mode", { on: !closed }) } : null,
      { name: "results", icon: "history", label: "Прошлые голосования", run: () => this.openVotings() },
    ]);
  }

  openTimer(anchor) {
    const other = element("input", { type: "number", min: 1, max: 600, placeholder: "минут", "aria-label": "Сколько минут",
      inputmode: "numeric" });
    const start = minutes => this.ask("timer", { action: "start", minutes });
    openMenu(anchor, [...TIMER_CHOICES.map(minutes => ({ name: `minutes-${minutes}`, icon: "clock", label: `${minutes} мин`,
      run: () => start(minutes) })),
      element("form", { class: "menuform", onsubmit: event => {
        event.preventDefault();
        if (Number(other.value) > 0) {
          start(Number(other.value));
          document.querySelector(".menu")?.remove();
        }
      } }, other, element("button", { type: "submit", class: "primary small" }, "Пуск"))]);
  }

  openVotingForm(chosen) {
    const votable = chosen.filter(id => VOTABLE.includes(this.screen.store.objects.get(id)?.type));
    formDialog("Голосование", [
      field("О чём", element("input", { name: "title", maxlength: 120, placeholder: "Что берём в работу", autocomplete: "off",
      autofocus: true })),
      field("Голосов у каждого", element("input", { name: "votes", type: "number", min: 1, max: 50, value: "3", required: true })),
      field("Минут, можно не заполнять", element("input", { name: "minutes", type: "number", min: 1, max: 600,
        placeholder: "пока не закончат" })),
      element("p", { class: "muted" }, votable.length ? `Голосуют только за выбранное: ${votable.length}.`
        : "Голосовать можно за любой объект. Чтобы только за некоторые, сначала выделите их."),
      element("p", { class: "muted" }, "Чужие голоса видны только в конце."),
    ], "Начать", async ({ title, votes, minutes }) => {
      this.voting = await call("voting_start", { board: this.screen.boardId, title, votes: Number(votes), objects: votable,
        ...(minutes ? { minutes: Number(minutes) } : {}) });
      this.show();
      this.showBadges();
      this.screen.store.hurry();
    });
  }

  openResult(voting) {
    const { store } = this.screen;
    const close = openDialog(voting.title, [
      element("p", { class: "muted" }, `Голосовали: ${voting.voted}. Начало: ${timeAgo(voting.created)}, ${voting.by}`),
      voting.results.length ? element("ol", { class: "results" }, voting.results.map(({ object, text, count }) => element("li", {},
        element("button", { type: "button", class: "ghost", disabled: !store.objects.has(object), onclick: () => {
          close();
          this.screen.showObject(store.objects.get(object));
        } }, element("b", {}, String(count)), element("span", {}, text))))) : element("p", {}, "Никто не отдал голоса."),
    ]);
  }

  async openVotings() {
    try {
      const { votings } = await call("votings", { board: this.screen.boardId });
      const close = openDialog("Голосования этой доски", votings.length ? element("div", { class: "stack" },
        votings.map(voting => element("button", {
        type: "button", class: "ghost wide", "data-voting": voting.id, onclick: async () => {
          close();
          const whole = await this.ask("voting", { id: voting.id });
          if (whole && !whole.open) {
            this.voting = whole;
            this.shownResult = whole.id;
            this.show();
            this.showBadges();
            this.openResult(whole);
          }
        } }, element("span", {}, voting.title), element("span", { class: "muted" },
        voting.open ? "идёт" : `${timeAgo(voting.created)}, голосовали: ${voting.voted}`)))) : element("p", {},
          "На этой доске ещё не голосовали."));
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  }
}
