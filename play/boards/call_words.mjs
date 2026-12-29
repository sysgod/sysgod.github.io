// The words of a call as a document on the board. Everybody records only their own microphone, on their own page, after their own «да»
// (ServiceKit/ai/sounds.mjs); the PC of the studio turns the voices into words, and whoever began it puts them on the board.
import { record } from "./ai_voice.mjs";
import { call } from "./api.mjs";
import { confirmDialog, element, timeAgo, toast } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { boardPeople } from "./people.mjs";

const LAST_WORDS_MS = 2500;
const LOOK_MS = 5000;
const LONGEST_WAIT_MS = 45 * 60000;
const DOC_LETTERS = 80000;
const STATES = { recording: "идёт запись", sound: "разбираю звук", hearing: "разбираю звук", failed: "не вышло" };

const ask = (operation, given = {}) => call(operation, given);
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

// Lines of one speaker one after another are one paragraph: a talk is read, not a table of seconds.
export function wordsToText({ lines, names }, nameOf) {
  const parts = [];
  for (const line of lines) {
    const last = parts.at(-1);
    if (last && last.who === line.who && last.text.length < 600) {
      last.text += ` ${line.text}`;
    } else {
      parts.push({ who: line.who, from: line.from || 0, text: line.text });
    }
  }
  const titleOf = who => names[who] || nameOf(who);
  return parts.map(({ who, from, text }) => `**${titleOf(who)}**, ${clock(from)}: ${text.replace(/\s+/g, " ").trim()}`).join("\n\n");
}

export class CallWords {
  constructor(box) {
    this.box = box;
    this.answered = new Set();
    this.asked = new Set();
    this.recording = null;
    this.id = "";
    this.isMine = false;
  }

  get meeting() {
    return this.box.meeting;
  }

  askStart() {
    confirmDialog("Слова звонка в документ", "Каждого в звонке спросят о согласии, и пишется голос только тех, кто согласился. После звонка"
      + " компьютер студии разберёт речь, и слова лягут документом на эту доску. Если он выключен, это случится, когда его включат.",
    "Начать", () => this.start());
  }

  async start() {
    const { boardId, store, live } = this.meeting.screen;
    const own = this.meeting.me.person;
    const people = [...new Set([...live.others].filter(([connection]) => this.box.inCall.has(connection)).map(([, person]) => person.id))]
      .filter(person => person !== own);
    try {
      const { id } = await ask("ai_sound_start", { kind: "meeting", title: `Звонок: ${store.board.title}`.slice(0, 120),
        place: { kind: "board", id: boardId }, people });
      this.id = id;
      this.isMine = true;
      this.answered.add(id);
      people.forEach(person => this.asked.add(person));
      await this.listen(id);
      await this.meeting.ask("call_words", { sound: id });
      this.meeting.show();
    } catch (error) {
      toast(`Слова не записываются: ${error.message}`, { isBad: true });
      this.id && ask("ai_sound_remove", { id: this.id, what: "all" }).catch(() => {});
      this.forget();
    }
  }

  async listen(id, offset = 0) {
    const source = this.box.talk.voice();
    this.id = id;
    if (!source) {
      toast("Вас не слышно, поэтому ваших слов в документе не будет");
      return;
    }
    this.recording = await record({ call: ask, id, source, offset, onProblem: error => toast(error.message, { isBad: true }) });
  }

  // Somebody has begun: my page asks me. The panel of the assistant asks the same question, so only one of the two is shown.
  changed(words) {
    if (!words) {
      this.id && !this.isMine && this.stopOwn();
      return;
    }
    if (this.box.isIn && !this.isMine && !this.answered.has(words.sound) && words.byId !== this.meeting.me.id
      && !document.querySelector(`[data-consent="${words.sound}"]`)) {
      this.consent(words);
    }
  }

  consent({ sound: id, by }) {
    const answer = async isYes => {
      this.answered.add(id);
      box.remove();
      try {
        await ask("ai_sound_answer", { id, yes: isYes });
        if (isYes) {
          const { sound } = await ask("ai_sound", { id });
          await this.listen(id, Math.max(0, (this.meeting.now() - sound.created) / 1000));
          this.meeting.show();
        }
      } catch (error) {
        toast(error.message, { isBad: true });
      }
    };
    const box = element("div", { class: "callconsent", role: "alertdialog", "aria-label": "Запись слов", "data-consent": id },
      element("p", {}, element("b", {}, by),
        " хочет записать слова звонка в документ доски. Пишется только ваш голос и только с вашего согласия."),
      element("div", { class: "actions" }, element("button", { type: "button", class: "primary", "data-action": "words-yes",
        onclick: () => answer(true) }, "Согласен"), element("button", { type: "button", class: "ghost", "data-action": "words-no",
        onclick: () => answer(false) }, "Нет")));
    this.meeting.screen.page.append(box);
    box.querySelector("button").focus({ preventScroll: true });
  }

  // Whoever comes into the call later is asked too.
  met() {
    if (!this.isMine) {
      return;
    }
    this.meeting.screen.live.others.forEach((person, connection) => {
      if (this.box.inCall.has(connection) && !this.asked.has(person.id) && person.id !== this.meeting.me.person) {
        this.asked.add(person.id);
        ask("ai_sound_join", { id: this.id, person: person.id }).catch(() => {});
      }
    });
  }

  async stopOwn() {
    const { recording } = this;
    this.recording = null;
    this.isMine || (this.id = "");
    await recording?.stop();
  }

  forget() {
    this.id = "";
    this.isMine = false;
    this.asked.clear();
  }

  async finish() {
    const { id } = this;
    if (!id || !this.isMine) {
      return;
    }
    await this.stopOwn();
    const others = this.box.inCall.size;
    this.forget();
    this.meeting.show();
    try {
      await call("call_words", { board: this.meeting.screen.boardId, sound: "" }).catch(() => {});
      // The pages of the others send their last seconds first.
      await new Promise(resolve => setTimeout(resolve, others ? LAST_WORDS_MS : 0));
      await ask("ai_sound_stop", { id });
      toast("Слова звонка разбираются. Документ ляжет на доску сам, пока она открыта, или из «Записи звонков»");
      await this.wait(id);
    } catch (error) {
      toast(error.message, { isBad: true });
    }
  }

  async wait(id) {
    const until = Date.now() + LONGEST_WAIT_MS;
    const { signal } = this.meeting.screen.stop;
    while (Date.now() < until && !signal.aborted) {
      const { sound } = await ask("ai_sound", { id }).catch(() => ({ sound: {} }));
      if (sound.state === "done") {
        await this.putDoc(id);
        return;
      }
      if (sound.state === "failed") {
        throw new Error(sound.problem || "Речь разобрать не вышло");
      }
      await new Promise(resolve => setTimeout(resolve, LOOK_MS));
    }
  }

  async putDoc(id) {
    const { screen } = this.meeting;
    const { sound } = await ask("ai_sound", { id });
    const known = new Map((await boardPeople(screen).catch(() => [])).map(person => [person.id, person.name]));
    const text = sound.lines.length ? wordsToText(sound, who => known.get(who)
      || (who === this.meeting.me.person ? this.meeting.me.name : who))
      : "Слов в записи не нашлось.";
    const { id: doc } = await ask("doc", { board: screen.boardId, title: sound.title || "Слова звонка", text: text.slice(0, DOC_LETTERS) });
    screen.store.hurry();
    toast(text.length > DOC_LETTERS
      ? "Слова звонка на доске, но поместились не все: целиком они в «Записи звонков»" : "Слова звонка на доске",
      { action: "Показать", onAction: () => {
        const object = screen.store.objects.get(doc);
        object && screen.showObject(object);
      } });
  }

  left() {
    this.isMine ? this.finish() : this.stopOwn();
  }

  pills() {
    return this.recording ? [element("div", { class: "pill words" }, icon("mic", 18), element("span", {}, "Ваш голос пишется в документ"),
      element("button", { type: "button", class: "ghost small", "data-action": "words-stop",
        onclick: () => (this.isMine ? this.finish() : this.refuse()) }, this.isMine ? "Закончить" : "Не писать меня"))] : [];
  }

  // A «no» after a «yes» takes back what was already sent (ServiceKit/ai/sounds.mjs).
  async refuse() {
    const { id } = this;
    await this.stopOwn();
    await ask("ai_sound_answer", { id, yes: false }).catch(error => toast(error.message, { isBad: true }));
    this.meeting.show();
  }

  async listOfWords() {
    const { boardId, store } = this.meeting.screen;
    const { sounds = [] } = await ask("ai_sounds", { place: { kind: "board", id: boardId } }).catch(() => ({}));
    return sounds.length ? [element("h3", {}, "Слова звонков"), element("ul", { class: "rows" }, sounds.map(sound => element("li", {
      "data-sound": sound.id }, element("div", { class: "row" }, element("b", {}, sound.title), element("span", { class: "muted" },
      STATES[sound.state] || timeAgo(sound.created))), sound.state === "done" && store.canEdit ? element("button", { type: "button",
      class: "ghost small", "data-action": "words-doc",
        onclick: () => this.putDoc(sound.id).catch(error => toast(error.message, { isBad: true })) },
    "Документом на доску") : null)))] : [];
  }
}
