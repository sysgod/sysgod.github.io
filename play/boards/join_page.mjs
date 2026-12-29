// The phone of a visitor, address #/join or #/join/482913 (catalogue "engage-join"). Nobody signs in here: the phone makes a secret of its
// own,
// the service knows it by that and tells only the question. The key of a studio person who happens to use this browser is never sent.
import { plainWords } from "./shared/activity_rules.mjs";
import { THEMES } from "./shared/colors.mjs";
import { answerNode, headNodes, mayAnswer, resultsNode, secondsLeft } from "./activity_answer.mjs";
import { serviceAddress } from "./api.mjs";
import { element, field } from "./dom.mjs";
import { preferences } from "./preferences.mjs";

const KEY = "boards_phone";
const NAME_KEY = "boards_phone_name";
const ASK_MS = 2000;
const TIMEOUT_MS = 15000;

const remember = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch { /* a closed storage: the phone is known until the page is closed */ }
  return value;
};

function readDevice() {
  const known = localStorage.getItem(KEY);
  return /^[0-9a-f]{48}$/.test(known || "") ? known : remember(KEY, [...crypto.getRandomValues(new Uint8Array(24))]
    .map(byte => byte.toString(16).padStart(2, "0")).join(""));
}

class JoinPage {
  constructor(page, code) {
    Object.assign(this, { page, code, device: readDevice(), key: "", failures: 0, stop: new AbortController() });
    addEventListener("hashchange", () => this.close(), { signal: this.stop.signal });
    this.ticker = setInterval(() => this.tick(), 500);
  }

  close() {
    this.stop.abort();
    clearInterval(this.ticker);
    clearTimeout(this.waiting);
  }

  async call(operation, given) {
    const answer = await fetch(serviceAddress(`/v1/${operation}`), { method: "POST", headers: { "Content-Type": "application/json" },
      credentials: "omit",
      signal: AbortSignal.timeout(TIMEOUT_MS), body: JSON.stringify({ device: this.device, ...given }) })
      .catch(() => {
        throw Object.assign(new Error("Нет связи. Проверьте интернет"), { status: 0 });
      });
    const body = await answer.json().catch(() => ({}));
    if (!answer.ok) {
      throw Object.assign(new Error(body.error || "Не получилось, попробуйте ещё раз"), { status: answer.status });
    }
    return body;
  }

  show(...nodes) {
    this.page.root.replaceChildren(element("main", { class: "joinpage" }, ...nodes));
  }

  // ---------------------------------------------------------------- the door

  showDoor(message = "") {
    this.key = "";
    clearTimeout(this.waiting);
    const problem = element("p", { class: "problem", role: "alert", hidden: !message }, message);
    const code = element("input", { name: "code", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 7, placeholder: "482 913",
      required: true,
      value: this.code, class: "codefield", autofocus: true });
    const name = element("input", { name: "name", maxlength: 40, autocomplete: "nickname", placeholder: "Можно не писать",
      value: localStorage.getItem(NAME_KEY)
      || "" });
    const button = element("button", { type: "submit", class: "primary", "data-action": "join-enter" }, "Войти");
    this.show(element("h1", {}, "Занятие"), element("form", { class: "stack", onsubmit: async event => {
      event.preventDefault();
      button.disabled = true;
      try {
        const given = remember(NAME_KEY, plainWords(name.value, 40));
        const state = await this.call("join_enter", { code: code.value, ...(given ? { name: given } : {}) });
        this.code = code.value.replace(/\D/g, "");
        this.take(state);
      } catch (error) {
        problem.textContent = error.message;
        problem.hidden = false;
      }
      button.disabled = false;
    } }, field("Шесть цифр с экрана", code), field("Ваше имя", name), element("p", { class: "muted" },
      "Имя увидят на встрече рядом с ответом. Если ответы собирают без имён, оно никуда не попадёт."), problem, button));
  }

  // ---------------------------------------------------------------- the question

  take(state) {
    if (state.over) {
      this.showOver();
      return;
    }
    this.state = state;
    this.shift = state.now - Date.now();
    const key = [state.state, state.step, state.accepts, state.mine.answered, state.shows].join();
    if (key !== this.key) {
      this.key = key;
      this.head = element("div", { class: "activityhead" });
      this.clock = element("p", { class: "activityclock", role: "timer" });
      this.results = element("div", { class: "activityresults" });
      this.show(this.head, this.clock, ...(mayAnswer(state) ? [answerNode(state, value => this.send(value))] : []), this.results);
    }
    this.head.replaceChildren(...headNodes(state));
    const waits = state.results || mayAnswer(state) ? [] : [element("p", { class: "muted", "data-part": "waiting" }, state.accepts
      || state.state !== "shown"
      ? "Смотрите на экран ведущего. Следующий вопрос появится здесь сам." : "Вопрос закончен. Следующий появится здесь сам.")];
    this.results.replaceChildren(...(state.results ? [resultsNode(state, preferences.isDark ? THEMES.dark : THEMES.light)] : waits));
    this.tick();
    this.askLater();
  }

  tick() {
    const left = this.state && secondsLeft(this.state, Date.now() + this.shift);
    if (this.clock) {
      this.clock.textContent = left === null || left === undefined ? "" : `Осталось: ${left} с`;
    }
  }

  async send(value) {
    await this.call("join_answer", { step: this.state.step, answer: { value } });
    this.take(await this.call("join_state", {}));
  }

  askLater() {
    clearTimeout(this.waiting);
    this.waiting = setTimeout(() => this.ask(), document.hidden ? ASK_MS * 5 : ASK_MS + this.failures * ASK_MS);
  }

  async ask({ isFirst = false } = {}) {
    try {
      const state = await this.call("join_state", {});
      this.failures = 0;
      if (this.stop.signal.aborted) {
        return;
      }
      state.over && isFirst ? this.showDoor() : this.take(state);
    } catch (error) {
      if (this.stop.signal.aborted) {
        return;
      }
      this.failures = Math.min(this.failures + 1, 5);
      isFirst ? this.showDoor(error.message) : this.askLater();
    }
  }

  showOver() {
    this.key = "";
    clearTimeout(this.waiting);
    this.show(element("h1", {}, "Занятие закончилось"), element("p", {}, "Спасибо! Ответы остались у ведущего."), element("button",
      { type: "button",
      class: "ghost", "data-action": "join-again", onclick: () => {
        this.code = "";
        this.showDoor();
      } }, "Ввести другой код"));
  }

  // A code in the address goes in by itself when this phone is not in that activity yet.
  async start() {
    document.title = "Занятие";
    if (!this.code) {
      await this.ask({ isFirst: true });
      return;
    }
    this.showDoor();
  }
}

export async function openJoin(page, code) {
  const join = new JoinPage(page, code);
  window.boardsJoin = join;   // for the gates
  await join.start();
}
