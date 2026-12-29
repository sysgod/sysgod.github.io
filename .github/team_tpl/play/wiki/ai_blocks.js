// Two blocks of the assistant inside a page (SK-02, block B10): a wish whose answer stands on the page and is asked again by a press, and a
// meeting whose
// words, decisions and tasks come from its recording.
//   ```ask            first the wish, "mate: 5" for a helper of one's own, after a line of --- the answer
//   ```record         "sound: <number>" of the recording; without it the block offers to record
import { askHelper } from "./askhelper.js";
import { openAssistant, openPanel } from "./ai_wiki.js";
import { call } from "./api.js";
import { button, icon, make, openMenu, timeText, toast } from "./dom.js";
import { drawReader } from "./readonly.js";
import { problemText } from "./state.js";

const SIGN = "---";
const LOOK_MS = 4000;

export function readAsk(value) {
  const lines = value.split("\n");
  const at = lines.findIndex(line => line.trim() === SIGN);
  const head = at < 0 ? lines : lines.slice(0, at);
  const mate = Number(head.find(line => /^mate:\s*\d+$/.test(line.trim()))?.split(":")[1]) || 0;
  return { mate, wish: head.filter(line => !/^mate:\s*\d+$/.test(line.trim())).join("\n").trim(),
    answer: at < 0 ? "" : lines.slice(at + 1).join("\n").trim() };
}
export const writeAsk = ({ wish, mate, answer }) => [wish.trim(), mate ? `mate: ${mate}` : "",
  ...(answer ? [SIGN, answer.trim()] : [])].filter(Boolean).join("\n");

export function drawAsk(row, host) {
  const { wish, mate, answer } = readAsk(row.value);
  const box = make("div", { class: "ask-block", data: { role: "ask-block" } });
  const wait = make("div", {});
  const field = make("textarea", { rows: "2", "aria-label": "Просьба Мурке",
    placeholder: "Что Мурка должна написать здесь? Например: кратко, что изменилось за неделю" });
  field.value = wish;
  field.addEventListener("keydown", event => event.stopPropagation());
  const canEdit = host.canEdit();
  async function ask(event) {
    const wanted = field.value.trim();
    if (!wanted) {
      field.focus();
      return;
    }
    const press = event.currentTarget;
    press.disabled = true;
    try {
      const got = await askHelper("page_write", { path: host.context.path, wish: wanted, after: 0 }, wait);
      host.changeRow(row, { value: writeAsk({ wish: wanted, mate, answer: got.answer }) }, { isRedrawn: true });
    } catch (error) {
      toast(problemText(error));
      press.disabled = false;
    }
  }
  const chooseMate = async event => {
    const anchor = event.currentTarget;
    const { mates } = await call("ai_mates", {});
    const put = mateId => host.changeRow(row, { value: writeAsk({ wish: "", mate: mateId, answer: "" }) }, { isRedrawn: true });
    openMenu(anchor, mates.length ? mates.map(entry => ({ label: `${entry.look} ${entry.name}`, run: () => put(entry.id) }))
      : [{ words: "Своих помощников пока нет" }], { label: "Чей разговор поставить" });
  };
  if (mate) {
    // The talk stands in the page: everybody who may ask this helper talks to it here, each with their own words.
    box.append(make("p", { class: "soft", text: "Открываю помощника…" }));
    openPanel().then(panel => panel.embed({ mate, place: { kind: "page", id: host.context.path } })).then(talk => box.replaceChildren(talk))
      .catch(error => box.replaceChildren(icon("lock"),
        make("span", { text: error.status === 404 ? "Этого помощника вам не открыли" : problemText(error) })));
    return box;
  }
  const talk = canEdit && !answer ? button("Помощник в странице", event => chooseMate(event).catch(error => toast(problemText(error))),
    { class: "quiet", icon: "comment", data: { role: "ask-mate" } }) : null;
  const press = canEdit ? button(answer ? "Обновить" : "Спросить",
    ask, { class: answer ? "quiet" : "primary", icon: answer ? "sync" : "murka", data: { role: "ask-run" } }) : null;
  box.append(...[make("div", { class: "ask-head" }, icon("murka"), canEdit && !answer ? field
    : make("span", { text: wish || "Мурка" }), talk, press),
    wait, answer ? make("div", { class: "ask-answer" }, drawReader(answer, host.context.path).root) : null].filter(Boolean));
  return box;
}

export const readRecord = value => value.match(/^sound:\s*(\S+)/m)?.[1] || "";
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const STATES = { recording: "Идёт запись", ending: "Запись заканчивается", hearing: "Перевожу разговор в слова",
  waiting: "Запись ждёт компьютер студии", failed: "Не вышло разобрать звук" };

export function drawRecord(row, host) {
  const id = readRecord(row.value);
  const place = { kind: "page", id: host.context.path };
  const box = make("div", { class: "record-block", data: { role: "record-block" } });
  if (!id) {
    box.append(icon("audio"), make("span", { text: "Встреча: разговор словами, решения и дела" }),
      ...(host.canEdit() ? [button("Записать", start, { class: "primary", data: { role: "record-start" } }),
      button("Выбрать запись", choose, { class: "quiet", data: { role: "record-choose" } })] : []));
    return box;
  }
  async function take(sound) {
    host.changeRow(row, { value: `sound: ${sound}` }, { isRedrawn: true });
  }
  async function start() {
    const panel = await openAssistant({ screen: "meetings", place });
    const off = panel.onSound(message => {
      if (message.state === "started" && message.mine) {
        off();
        take(message.sound);
      }
    });
  }
  async function choose(event) {
    const { sounds } = await call("ai_sounds", {});
    openMenu(event.target, sounds.length ? sounds.slice(0,
      20).map(sound => ({ label: sound.title, note: timeText(sound.created), run: () => take(sound.id) }))
        : [{ words: "Записей пока нет" }], { label: "Записи" });
  }

  let timer = 0;
  async function draw() {
    const { sound } = await call("ai_sound", { id });
    if (sound.state !== "done") {
      box.replaceChildren(icon("audio"), make("span", { text: `${sound.title}. ${STATES[sound.state] || ""}` }), button("Открыть",
        open, { class: "quiet" }));
      timer = setTimeout(() => box.isConnected && draw().catch(() => {}), LOOK_MS);
      return;
    }
    const { summary } = sound;
    const nameOf = who => sound.names[who] || host.nameOf?.(who) || who;
    const list = (title, entries, look = entry => entry.text) => (entries?.length
      ? [make("h4", { text: title }), make("ul", {}, entries.map(entry => make("li", {}, make("span", { text: look(entry) }),
      entry.at ? button(entry.at, () => openAssistant({ screen: "sound", id, line: entry.line }), { class: "quiet small",
        title: "Где это сказано" }) : null)))] : []);
    const notes = make("textarea", { rows: "2", "aria-label": "Свои заметки", placeholder: "Свои заметки", disabled: !host.canEdit(),
      onchange: () => call("ai_sound_set", { id, notes: notes.value }).catch(error => toast(problemText(error))) });
    notes.value = sound.notes || "";
    notes.addEventListener("keydown", event => event.stopPropagation());
    box.classList.add("is-ready");
    box.replaceChildren(make("div", { class: "ask-head" }, icon("audio"), make("b", { text: sound.title }),
      make("small", { text: sound.seconds ? clock(sound.seconds) : "" }), button(summary ? "Открыть" : "Сделать итоги",
        open, { class: summary ? "quiet" : "primary", data: { role: "record-open" } })),
      notes, ...list("Главное", summary?.points), ...list("Решили", summary?.decisions),
        ...list("Дела", summary?.tasks, entry => `${entry.text}${entry.who ? `, ${nameOf(entry.who)}` : ""}${entry.due ? `, до ${entry.due}`
          : ""}`),
      make("details", {}, make("summary", { text: "Весь разговор" }),
        make("div", { class: "record-lines" }, sound.lines.map(line => make("p", {},
          make("b", { text: `${clock(line.from || 0)} ${nameOf(line.who) || ""} ` }), line.text)))));
  }
  const open = () => openAssistant({ screen: "sound", id });
  box.append(make("span", { text: "Открываю запись…" }));
  draw().catch(error => {
    clearTimeout(timer);
    box.replaceChildren(icon("lock"), make("span", { text: error.status === 404 || error.status === 403
      ? "Эту запись видят только участники встречи" : problemText(error) }));
  });
  return box;
}
